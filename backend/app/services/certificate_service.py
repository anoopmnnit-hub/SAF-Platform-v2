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
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.clients.llm_extraction_client import LLMExtractionClient
from app.db import models
from app.db.session import SessionLocal
from app.repositories.certificate_repository import CertificateRepository
from app.repositories.upload_log_repository import UploadLogRepository
from app.schemas import CertificateCreate
from app.utils.date_utils import parse_date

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
        return self._repo.create(entity)

    def update_certificate(
        self, certificate_id: str, payload: CertificateCreate
    ) -> Optional[models.Certificate]:
        """Update mutable fields. Returns ``None`` when not found."""
        cert = self._repo.get_by_id(certificate_id)
        if cert is None:
            return None
        return self._repo.update(cert, payload.model_dump())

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

        Opens its own DB session because the request-scoped session will have
        closed before this task executes.
        """
        db = SessionLocal()
        settings = get_settings()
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
            except Exception as llm_err:  # noqa: BLE001
                logger.warning(
                    "[CertService] LLM extraction failed (%s) — using regex fallback.",
                    llm_err,
                )
                parsed_json = _regex_fallback_extract(file_path)
                extraction_method = "regex_fallback"

            # Map the 55-field JSON to the 10-column Certificate DB model
            cert_id, entity = _map_to_certificate(parsed_json, file_path)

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


def _map_to_certificate(parsed: dict, file_path: str) -> tuple[str, models.Certificate]:
    """
    Map all 55 LLM-extracted JSON fields to the ``Certificate`` ORM model.

    Returns
    -------
    tuple[str, Certificate]
        The resolved ``CertificateID`` and the populated model instance.
    """
    # ── Identity ─────────────────────────────────────────────────────────────
    cert_id = str(
        parsed.get("PoS Number")
        or parsed.get("UniqueNumber")
        or f"CERT-PDF-{datetime.now().strftime('%H%M%S')}"
    )
    batch_no = str(
        parsed.get("Certificate Number")
        or parsed.get("CertificateNumber")
        or f"BATCH-{datetime.now().strftime('%H%M%S')}"
    )

    # ── Core numeric fields ───────────────────────────────────────────────────
    vol_mt = _safe_float(
        parsed.get("Certified Quantity (mt)") or parsed.get("Quantity")
    )
    vol_m3 = _safe_float(parsed.get("Certified Quantity (m3)"))
    energy = _safe_float(parsed.get("Energy Content (MJ)"))
    ghg = _safe_float(
        parsed.get("Total GHG Emissions (gCO2eq/MJ)") or parsed.get("EnergyContent_MJ")
    )

    # ── Dates ─────────────────────────────────────────────────────────────────
    date_str = parsed.get("Date of Issuance") or parsed.get("IssuanceDate")
    issue_date = parse_date(str(date_str)) if date_str else datetime.today().date()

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
        IssuingBody=_safe_str(
            parsed.get("Supplier Certification System")
            or parsed.get("IssuingSystem")
            or "Unknown"
        ),
        IssueDate=issue_date,
        FileLink=str(file_path),
        # ── Extended 55-field columns ─────────────────────────────────────────
        DateOfIssuance=_safe_str(parsed.get("Date of Issuance")),
        ContractNumber=_safe_str(parsed.get("Contract Number")),
        SupplierName=_safe_str(parsed.get("Supplier Name")),
        SupplierAddress=_safe_str(parsed.get("Supplier Address")),
        SupplierCertSystem=_safe_str(parsed.get("Supplier Certification System")),
        CertNumber=_safe_str(parsed.get("Certificate Number")),
        RecipientName=_safe_str(parsed.get("Recipient Name")),
        RecipientAddress=_safe_str(parsed.get("Recipient Address")),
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
        EnergyContentMJ=energy or None,
        TotalGHGEmissions=ghg or None,
        EUREDCompliant=_safe_str(parsed.get("EU RED Compliant")),
        ISCCCompliant=_safe_str(parsed.get("ISCC Compliant")),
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
        for page in pdf.pages[:3]:
            page_text = page.extract_text()
            if page_text:
                text += str(page_text) + "\n"

    def _find(pattern: str) -> Optional[str]:
        m = re.search(pattern, text, re.IGNORECASE)
        return m.group(1).strip() if m else None

    cert_id = _find(
        r"Unique\s*(?:Number|No\.?)\s*(?:of\s*the\s*(?:PoS|Sustainability\s*Declaration))?[\s:]*([A-Za-z0-9\-]+)"
    )
    issuer = (
        "ISCC EU"
        if "ISCC EU" in text
        else ("ISCC PLUS" if "ISCC PLUS" in text else "Unknown")
    )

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
