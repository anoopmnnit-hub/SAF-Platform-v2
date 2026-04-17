"""
app/services/certificate_service.py
--------------------------------------
Business logic layer for the Certificates domain.

This service orchestrates:
  1. LLM-based PDF extraction via ``LLMExtractionClient``.
  2. Regex-based fallback extraction when LLM fails.
  3. Mapping raw extracted JSON fields to the ``Certificate`` DB model.
  4. Duplicate detection and structured result reporting.
  5. Upload log lifecycle management.

The service is deliberately isolated from FastAPI so that:
  - The background task can run with its own DB session (no request context).
  - Each layer can be tested independently with mocked dependencies.
"""

from __future__ import annotations

import logging
import re
from datetime import date, datetime
from typing import Optional

import pdfplumber
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.clients.llm_extraction_client import LLMExtractionClient
from app.db import models
from app.db.session import SessionLocal
from app.repositories.certificate_repository import CertificateRepository
from app.repositories.upload_log_repository import UploadLogRepository
from app.schemas import CertificateCreate
from app.utils.date_utils import parse_date
from app.utils.geo_utils import normalize_country
from app.utils.s3 import S3Client, build_s3_key

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Certificate Service
# ---------------------------------------------------------------------------


class CertificateService:
    """
    High-level operations for the Certificates domain.

    Parameters
    ----------
    db:
        Active ``Session`` injected by a FastAPI dependency. Background tasks
        must construct this with ``SessionLocal()`` directly.
    """

    def __init__(self, db: Session) -> None:
        self._repo = CertificateRepository(db)
        self._log_repo = UploadLogRepository(db)

    # ------------------------------------------------------------------
    # CRUD helpers
    # ------------------------------------------------------------------

    def list_certificates(
        self,
        page: int,
        size: int,
        feedstock: Optional[str] = None,
        pathway: Optional[str] = None,
        origin: Optional[str] = None,
        issuing_body: Optional[str] = None,
        issue_date_start: Optional[date] = None,
        issue_date_end: Optional[date] = None,
    ) -> tuple[list[models.Certificate], int]:
        """Return a paginated list of certificates."""
        return self._repo.list_paginated(
            page=page,
            size=size,
            feedstock=feedstock,
            pathway=pathway,
            origin=origin,
            issuing_body=issuing_body,
            issue_date_start=issue_date_start,
            issue_date_end=issue_date_end,
        )

    def create_certificate(self, payload: CertificateCreate) -> models.Certificate:
        """Persist a manually created certificate record."""
        entity = models.Certificate(**payload.model_dump())
        self.apply_volume_conversions(entity)
        return self._repo.create(entity)

    def update_certificate(
        self, certificate_id: str, payload: CertificateCreate
    ) -> Optional[models.Certificate]:
        """Update mutable fields. Returns ``None`` when not found."""
        cert = self._repo.get_by_id(certificate_id)
        if cert is None:
            return None
        
        # Apply conversion logic to the payload data
        data = payload.model_dump()
        # Create a temporary entity to run the conversion logic
        # Apply volume conversions (force 'man_' prefix because this is an edit)
        temp_entity = models.Certificate(**data)
        self.apply_volume_conversions(temp_entity, is_manual=True)
        
        # Merge calculated values back into data dict
        data["CertifiedQuantityMT"] = temp_entity.CertifiedQuantityMT
        data["CertifiedQuantityM3"] = temp_entity.CertifiedQuantityM3
        data["CertifiedVolume"] = temp_entity.CertifiedVolume
        data["QuantitySource"] = temp_entity.QuantitySource
        data["ConversionFactor"] = temp_entity.ConversionFactor
        
        return self._repo.update(cert, data)

    def apply_volume_conversions(self, cert: models.Certificate, is_manual: bool = False) -> None:
        """
        Derives missing volume units (mt <-> m3) based on a conversion factor.
        - Lookups Supplier for a custom ConversionFactor; defaults to 1.5.
        - Records source with 'pdf_' or 'man_' prefix.
        """
        SAF_FACTOR = 1.5
        supplier_name = (cert.SupplierName or "").strip()
        
        if supplier_name:
            # Normalized lookup: strip dots and spaces to match "B.V." vs "BV" or "Trace On" vs "TraceOn"
            norm_search = supplier_name.lower().replace(".", "").replace(" ", "")
            supplier = self._repo._db.query(models.Supplier).filter(
                func.replace(func.replace(func.lower(models.Supplier.SupplierName), ".", ""), " ", "") == norm_search
            ).first()
            if supplier and supplier.ConversionFactor:
                SAF_FACTOR = float(supplier.ConversionFactor)
        
        # Coerce to float
        val_mt = float(cert.CertifiedQuantityMT or cert.CertifiedVolume or 0.0)
        val_m3 = float(cert.CertifiedQuantityM3 or 0.0)
        
        # Determine prefix
        prefix = "man_" if (is_manual or not cert.FileLink) else "pdf_"
        
        # 1. Logic for PDFs (Extraction)
        if not is_manual:
            # If both are present in PDF, keep them exactly as is (no recalculation)
            source = cert.QuantitySource or ""
            base_source = source.replace("pdf_", "")
            
            if base_source == "both":
                cert.CertifiedQuantityMT = val_mt
                cert.CertifiedQuantityM3 = val_m3
                cert.CertifiedVolume = val_mt
                cert.QuantitySource = "pdf_both"
                if val_mt > 0:
                    cert.ConversionFactor = round(val_m3 / val_mt, 6)
                else:
                    cert.ConversionFactor = SAF_FACTOR
                return

            if base_source == "mt" or (val_mt > 0 and val_m3 == 0):
                cert.CertifiedQuantityM3 = round(val_mt * SAF_FACTOR, 4)
                cert.CertifiedQuantityMT = val_mt
                cert.CertifiedVolume = val_mt
                cert.QuantitySource = "pdf_mt"
            elif base_source == "m3" or (val_m3 > 0 and val_mt == 0):
                cert.CertifiedQuantityMT = round(val_m3 / SAF_FACTOR, 4)
                cert.CertifiedQuantityM3 = val_m3
                cert.CertifiedVolume = cert.CertifiedQuantityMT
                cert.QuantitySource = "pdf_m3"
            else:
                # Fallback
                cert.QuantitySource = "pdf_mt"
                cert.CertifiedQuantityM3 = round(val_mt * SAF_FACTOR, 4)

        # 2. Logic for Manual Edits (UI)
        else:
            # Respect the QuantitySource hint if passed from frontend (man_mt or man_m3)
            hint = (cert.QuantitySource or "").replace("pdf_", "")
            
            if hint == "man_m3":
                cert.CertifiedQuantityMT = round(val_m3 / SAF_FACTOR, 4)
                cert.CertifiedQuantityM3 = val_m3
                cert.CertifiedVolume = cert.CertifiedQuantityMT
                cert.QuantitySource = "man_m3"
            else:
                # Default to MT lead if hint is man_mt or missing
                cert.CertifiedQuantityMT = val_mt
                cert.CertifiedQuantityM3 = round(val_mt * SAF_FACTOR, 4)
                cert.CertifiedVolume = val_mt
                cert.QuantitySource = "man_mt"
        
        # In all calc cases, set the ConversionFactor to the standard/supplier factor used
        cert.ConversionFactor = SAF_FACTOR

    def delete_certificate(self, certificate_id: str) -> bool:
        """Delete a certificate. Returns ``False`` when not found."""
        cert = self._repo.get_by_id(certificate_id)
        if cert is None:
            return False
        self._repo.delete(cert)
        return True

    def get_certificate(self, certificate_id: str) -> Optional[models.Certificate]:
        """Get a certificate by ID. Returns ``None`` when not found."""
        return self._repo.get_by_id(certificate_id)

    def delete_upload_log(
        self, log_id: int, delete_record: bool = False
    ) -> Optional[dict]:
        """
        Delete a log entry, its physical PDF, and optionally the certificate.

        Returns
        -------
        dict | None
            Summary of what was deleted, or ``None`` when log not found.
        """
        log = self._log_repo.get_by_id(log_id)
        if not log:
            return None

        deleted_cert = False
        if delete_record:
            deleted_cert = self._delete_associated_certificate(log)

        from app.utils.file_utils import remove_file_and_empty_dir

        deleted_file = remove_file_and_empty_dir(log.file_path or "")

        self._log_repo.delete(log)
        return {
            "message": "Upload log deleted successfully",
            "log_id": log_id,
            "file_deleted": deleted_file,
            "certificate_record_deleted": deleted_cert,
        }

    def _delete_associated_certificate(self, log: models.FileUploadLog) -> bool:
        """Remove the certificate record linked to an upload log."""
        count = 0
        if log.file_path:
            for cert in self._repo.get_by_file_path(log.file_path):
                self._repo.delete(cert)
                count += 1

        # Fallback: look up by CertificateID stored in details
        if count == 0 and log.details:
            try:
                successful = log.details.get("successful", [])
                if successful:
                    cert_id = successful[0].get("id")
                    cert = self._repo.get_by_id(cert_id) if cert_id else None
                    if cert:
                        self._repo.delete(cert)
                        count += 1
            except Exception:  # noqa: BLE001
                pass

        return count > 0

    # ------------------------------------------------------------------
    # Background PDF processing
    # ------------------------------------------------------------------

    def process_pdf_upload(self, log_id: int, file_path: str) -> None:
        """
        Background task: run LLM extraction on a PDF and persist the result.

        After extraction:
          1. The PDF is uploaded to S3 (if S3_ENABLED=true).
          2. ``FileLink`` in the DB is set to the S3 URL (or local path as fallback).
          3. The local temp file is removed after a successful S3 upload.

        Opens its own DB session because the request-scoped session will have
        closed before this task executes.
        """
        db = SessionLocal()
        settings = get_settings()
        s3 = S3Client()
        try:
            cert_repo = CertificateRepository(db)
            log_repo = UploadLogRepository(db)

            log = log_repo.get_by_id(log_id)
            if not log:
                return
            log_repo.mark_processing(log)

            successful: list = []
            skipped: list = []
            errors: list = []
            extraction_method = "unknown"

            try:
                llm_client = LLMExtractionClient(settings)
                parsed_json = llm_client.extract(file_path)
                extraction_method = parsed_json.get(
                    "_extraction_method", llm_client._settings.LLM_PROVIDER
                )
                if "gemini" in str(extraction_method).lower():
                    extraction_method = "g_api_ai"
            except Exception as llm_err:  # noqa: BLE001
                logger.warning(
                    "[CertService] LLM extraction failed (%s) — using regex fallback.",
                    llm_err,
                )
                parsed_json = _regex_fallback_extract(file_path)
                extraction_method = "regex_fallback"

            # ── S3 Upload ────────────────────────────────────────────────────
            # Try to upload the PDF to S3; fall back to local path on failure.
            effective_file_link = file_path  # default: local disk
            if settings.S3_ENABLED and s3.enabled:
                s3_key = build_s3_key("certificates", file_path)
                s3_url = s3.upload_file(file_path, s3_key, content_type="application/pdf")
                if s3_url:
                    effective_file_link = s3_url
                    # Update the log record to point to the S3 URL
                    log.file_path = s3_url
                    # Clean up local temp file after successful S3 upload
                    try:
                        import os
                        os.remove(file_path)
                        logger.info("[CertService] Removed local temp file: %s", file_path)
                    except OSError:
                        pass  # non-fatal

            # Map the 55-field JSON to the Certificate DB model with strict validation
            try:
                cert_id, entity = _map_to_certificate(db, parsed_json, effective_file_link)
                
                # Apply standard volume conversions (handles Supplier lookup and fallback)
                self.apply_volume_conversions(entity)

                if cert_repo.exists(cert_id):
                    skipped.append(
                        {
                            "row": 1,
                            "id": cert_id,
                            "reason": "Certificate ID already exists",
                            "extracted_data": parsed_json,
                        }
                    )
                else:
                    cert_repo.create(entity)
                    successful.append(
                        {"row": 1, "id": cert_id, "extracted_data": parsed_json}
                    )
            except ValueError as val_err:
                errors.append(
                    {
                        "row": 1,
                        "id": "Unidentified",
                        "error": str(val_err),
                        "extracted_data": parsed_json
                    }
                )

            summary = (
                f"Processed 1 PDF via {extraction_method}. "
                f"{len(successful)} successful, {len(skipped)} skipped, "
                f"{len(errors)} errors."
            )
            log_repo.mark_completed(
                log,
                summary,
                {
                    "message": summary,
                    "successful": successful,
                    "skipped": skipped,
                    "errors": errors,
                },
            )

        except Exception as exc:  # noqa: BLE001
            db.rollback()
            logger.exception("PDF processing failed for log %d: %s", log_id, exc)
            log = (
                db.query(models.FileUploadLog)
                .filter(models.FileUploadLog.id == log_id)
                .first()
            )
            if log:
                UploadLogRepository(db).mark_failed(log, str(exc))
        finally:
            db.close()


# ---------------------------------------------------------------------------
# Private module-level helpers (pure functions — easy to unit test)
# ---------------------------------------------------------------------------


def _safe_float(value: object, fallback: float = 0.0) -> float:
    """Coerce a value to float, stripping comma-decimals; use fallback on error."""
    if value is None:
        return fallback
    try:
        return float(str(value).replace(",", ""))
    except (ValueError, TypeError):
        return fallback


def _safe_str(value: object, max_len: int = 500) -> str:
    """Coerce a value to string; return empty string for None/falsy."""
    if value is None:
        return ""
    s = str(value).strip()
    return s[:max_len] if max_len else s


def _map_to_certificate(db: Session, parsed: dict, file_path: str) -> tuple[str, models.Certificate]:
    """
    Map all 55 LLM-extracted JSON fields to the ``Certificate`` ORM model.

    Returns
    -------
    tuple[str, Certificate]
        The resolved ``CertificateID`` and the populated model instance.
    """
    # ── Identity (Strictly required) ────────────────────────────────────────
    pos_no = parsed.get("PoS Number") or parsed.get("UniqueNumber")
    if not pos_no or str(pos_no).strip() == "":
        raise ValueError("Missing 'PoS Number' or 'Unique ID' in PDF — cannot identify certificate.")
    
    cert_id = str(pos_no).strip()
    
    # Batch/Supplier license number
    batch_no = str(
        parsed.get("Certificate Number")
        or parsed.get("CertificateNumber")
        or ""
    )
    
    # ── Core numeric fields ───────────────────────────────────────────────────
    vol_mt = _safe_float(
        parsed.get("Certified Quantity (mt)") or parsed.get("Quantity")
    )
    vol_m3 = _safe_float(parsed.get("Certified Quantity (m3)"))
    
    # Strict Volume Validation
    if vol_mt <= 0 and vol_m3 <= 0:
        raise ValueError("No volume (MT or M3) found in PDF — rejecting blank record.")

    energy = _safe_float(parsed.get("Energy Content (MJ)"))
    ghg = _safe_float(
        parsed.get("Total GHG Emissions (gCO2eq/MJ)") or parsed.get("EnergyContent_MJ")
    )

    # Note: Volume conversion logic has been moved to CertificateService.apply_volume_conversions
    # to maintain DRY across manual and PDF paths. We just extract raw values here.
    # Detection logic: Did the LLM actually extract a non-empty value for these units?
    def is_found(v):
        if v is None: return False
        s = str(v).strip()
        if s == "" or s == "0" or s == "0.0": return False
        try:
            return float(s) > 0
        except:
            return False

    has_mt = is_found(parsed.get("Certified Quantity (mt)") or parsed.get("Quantity"))
    has_m3 = is_found(parsed.get("Certified Quantity (m3)"))
    
    if has_mt and has_m3:
        quantity_source = "pdf_both"
    elif has_mt:
        quantity_source = "pdf_mt"
    elif has_m3:
        quantity_source = "pdf_m3"
    else:
        # Fallback if AI found neither: default to MT being the 'PDF' source
        quantity_source = "pdf_mt"

    date_str = parsed.get("Date of Issuance") or parsed.get("IssuanceDate")
    issue_date = parse_date(str(date_str)) if date_str else datetime.today().date()

    issuing_system = _safe_str(
        parsed.get("Supplier Certification System")
        or parsed.get("IssuingSystem")
    )
    
    # ── Post-extraction reinforcement for ISCC PLUS (Independent of AI output) ──
    raw_text_upper = _safe_str(parsed.get("_raw_text", "")).upper()
    if not raw_text_upper:
        # Fallback to checking the entire parsed dict if _raw_text is missing
        raw_text_upper = str(parsed).upper()
    
    if "ISCC PLUS" in raw_text_upper or "ISCC+" in raw_text_upper:
        if issuing_system != "ISCC PLUS":
            logger.info("[CertService] Upgrading System to ISCC PLUS (found in raw text).")
            issuing_system = "ISCC PLUS"
    elif not issuing_system:
        # If still nothing, check if generic "ISCC" or others are in text
        if "ISCC EU" in raw_text_upper:
            issuing_system = "ISCC EU"
        elif "ISCC" in raw_text_upper:
            issuing_system = "ISCC"
        else:
            logger.info("[CertService] No certification system found in LLM or text.")
            issuing_system = "Unknown"

    # Sync ISCC compliance if system is ISCC
    iscc_compliant = _safe_str(parsed.get("ISCC Compliant"))
    if "ISCC" in issuing_system.upper() and not iscc_compliant:
        iscc_compliant = "Yes"

    entity = models.Certificate(
        # ── Original 10 core columns ─────────────────────────────────────────
        CertificateID=cert_id,
        BatchNo=batch_no,
        CertifiedVolume=vol_mt,
        Feedstock=_safe_str(
            parsed.get("Raw Material Type") or parsed.get("FeedstockType") or "Unknown",
            50,
        ),
        Pathway=_safe_str(
            parsed.get("Product Type")
            or parsed.get("ProductSpecification")
            or "Unknown",
            50,
        ),
        GHGIntensity=ghg,
        CountryOfOrigin=_safe_str(
            parsed.get("Country of Raw Material Origin")
            or parsed.get("CountryOfOrigin")
            or "Unknown",
            50,
        ),
        IssuingBody=issuing_system,
        IssueDate=issue_date,
        FileLink=str(file_path),
        # ── Extended 55-field columns ─────────────────────────────────────────
        DateOfIssuance=_safe_str(parsed.get("Date of Issuance")),
        ContractNumber=_safe_str(parsed.get("Contract Number")),
        SupplierName=_safe_str(parsed.get("Supplier Name")),
        SupplierAddress=_safe_str(parsed.get("Supplier Address")),
        SupplierCountry=normalize_country(_safe_str(parsed.get("Supplier Country"))),
        SupplierCertSystem=issuing_system,
        CertNumber=_safe_str(parsed.get("Certificate Number")),
        RecipientName=_safe_str(parsed.get("Recipient Name")),
        RecipientAddress=_safe_str(parsed.get("Recipient Address")),
        RecipientCountry=normalize_country(_safe_str(parsed.get("Recipient Country"))),
        DispatchPointAddress=_safe_str(parsed.get("Dispatch Point Address")),
        ReceivingPointAddress=_safe_str(parsed.get("Receiving Point Address")),
        DateOfDispatch=_safe_str(parsed.get("Date of Dispatch")),
        ProductType=_safe_str(parsed.get("Product Type")),
        RawMaterialType=_safe_str(parsed.get("Raw Material Type")),
        AdditionalInformation=_safe_str(parsed.get("Additional Information")),
        CountryOfRawMaterialOrigin=_safe_str(
            parsed.get("Country of Raw Material Origin")
        ),
        CountryOfBiofuelProduction=_safe_str(
            parsed.get("Country of Biofuel Production")
        ),
        StartDateOfBiofuelUse=_safe_str(parsed.get("Start date of biofuel use")),
        CertifiedQuantityMT=vol_mt or None,
        CertifiedQuantityM3=vol_m3 or None,
        QuantitySource=quantity_source,
        ConversionFactor=None,
        EnergyContentMJ=energy or None,
        TotalGHGEmissions=ghg or None,
        EUREDCompliant=_safe_str(parsed.get("EU RED Compliant")),
        ISCCCompliant=iscc_compliant or _safe_str(parsed.get("ISCC Compliant")),
        ChainOfCustody=_safe_str(parsed.get("Chain of Custody")),
        ComplyWithArt29RED3=_safe_str(parsed.get("Comply with Art 29/RED3")),
        CultivatedAsIntermediateCrop=_safe_str(
            parsed.get("Cultivated as intermediate Crop")
        ),
        LowILUCRisk=_safe_str(parsed.get("Low ILUC Risk")),
        MeetsDefinitionOfWaste=_safe_str(parsed.get("Meets definition of waste")),
        PermitNumberWaste=_safe_str(parsed.get("Permit number waste")),
        SupportForProduction=_safe_str(parsed.get("Support for production")),
        SupportScheme=_safe_str(parsed.get("Support Scheme")),
        DefaultRED3Applied=_safe_str(parsed.get("Default RED 3 applied")),
        Eec=_safe_str(parsed.get("Eec")),
        El=_safe_str(parsed.get("El")),
        Ep=_safe_str(parsed.get("Ep")),
        Etd=_safe_str(parsed.get("Etd")),
        Eu=_safe_str(parsed.get("Eu")),
        Esca=_safe_str(parsed.get("Esca")),
        Eccs=_safe_str(parsed.get("Eccs")),
        Eccr=_safe_str(parsed.get("Eccr")),
        EUnit=_safe_str(parsed.get("E Unit")),
        ESCASavings=_safe_str(parsed.get("ESCA Savings")),
        NUTS2Area=_safe_str(parsed.get("NUTS2 Area")),
        AllocatedToHeat=_safe_str(parsed.get("Allocated to heat (gCO2eq/MJ heat)")),
        AllocatedToElectricity=_safe_str(
            parsed.get("Allocated to electricity (gCO2eq/MJ electricity)")
        ),
        Transport=_safe_str(parsed.get("Transport")),
        ElectricityProduction=_safe_str(parsed.get("Electricity Production")),
        ElectricityOutermost=_safe_str(parsed.get("Electricity Outermost")),
        HeatingAndCooling=_safe_str(parsed.get("Heating and Cooling")),
        CoalSubstitution=_safe_str(parsed.get("Coal Substitution")),
        FSS=_safe_str(parsed.get("FSS")),
        EUDR=_safe_str(parsed.get("EUDR")),
        NonGMOFood=_safe_str(parsed.get("Non-GMO Food")),
        NonGMOTechnical=_safe_str(parsed.get("Non-GMO Technical")),
        Others=_safe_str(parsed.get("Others")),
    )
    return cert_id, entity


def _regex_fallback_extract(file_path: str) -> dict:
    """
    Minimal regex-based extraction when all LLM stages fail.

    Returns a dict using the same key names as the LLM output schema so
    ``_map_to_certificate`` can consume it without branching.
    """
    text = ""
    with pdfplumber.open(file_path) as pdf:
        for page in pdf.pages[:6]:
            page_text = page.extract_text()
            if page_text:
                text += str(page_text) + "\n"

    def _find(pattern: str) -> Optional[str]:
        m = re.search(pattern, text, re.IGNORECASE)
        return m.group(1).strip() if m else None

    cert_id = _find(
        r"Unique\s*(?:Number|No\.?)\s*(?:of\s*the\s*(?:PoS|Sustainability\s*Declaration))?[\s:]*([A-Za-z0-9\-]+)"
    )
    # Enhanced inference for Certification System
    issuer = "Unknown"
    text_upper = text.upper()
    if "ISCC PLUS" in text_upper:
        issuer = "ISCC PLUS"
    elif "ISCC EU" in text_upper:
        issuer = "ISCC EU"
    elif "REDCERT-EU" in text_upper or "REDCERT" in text_upper:
        issuer = "REDcert-EU"
    elif "SURE" in text_upper:
        issuer = "SURE"
    elif "KBS" in text_upper:
        issuer = "KBS"
    elif "BETTER BIOMASS" in text_upper:
        issuer = "Better Biomass"
    elif "ISCC" in text_upper:
        issuer = "ISCC"

    return {
        "PoS Number": cert_id,
        "Certificate Number": _find(r"Certificate\s*Number[\s:]*([A-Za-z0-9\-]+)"),
        "Certified Quantity (mt)": _find(r"(?:Quantity|Volume)[\s:]*([\d\.,]+)"),
        "Total GHG Emissions (gCO2eq/MJ)": _find(
            r"Energy\s*content\s*\(MJ\)[\s:]*([\d\.,]+)"
        ),
        "Raw Material Type": _find(
            r"(?:Type\s*of\s*Raw\s*Material|Type\s*of\s*product)[\s:]*([A-Za-z\s\(\)]+)"
        ),
        "Product Type": _find(r"Product\s*specification[\s:]*([A-Za-z\s\(\)]+)"),
        "Country of Raw Material Origin": _find(
            r"Country\s*of\s*[Oo]rigin.*?[\s:]*([A-Za-z\s]+)"
        ),
        "Date of Issuance": _find(
            r"Date\s*of\s*[Ii]ssuance.*?[\s:]*([\d\-/]+|[A-Za-z]+\s+\d{1,2},?\s+\d{4})"
        ),
        "Supplier Certification System": issuer,
        "_extraction_method": "regex_fallback",
    }
