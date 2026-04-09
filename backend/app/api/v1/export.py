from __future__ import annotations

import io
import os
import re
import zipfile
import openpyxl
import logging
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.api.v1.auth import get_current_user
from app.db import models as db_models
from app.db.session import get_db

logger = logging.getLogger(__name__)

# Security: Restore authentication
router = APIRouter(dependencies=[Depends(get_current_user)])

# Lazy S3 client
from app.utils.s3 import S3Client as _S3Client
_s3 = _S3Client()

@router.get("/options")
def get_export_options(
    group_by: str = "airport",
    db: Session = Depends(get_db),
):
    """
    Return distinct group values for the given group_by mode.
    Used for filtering the export portal by specific airports, countries, etc.
    """
    all_certs = db.query(db_models.Certificate).all()

    def get_value(cert) -> str:
        if group_by == "airport":
            raw = getattr(cert, "ReceivingPointAddress", None) or ""
            # Regex to find 3-letter uppercase IATA code (e.g., LHR, FRA)
            match = re.search(r'\b([A-Z]{3})\b', str(raw))
            return match.group(1) if match else (str(raw).strip() or "General Delivery")
        elif group_by == "country":
            return (getattr(cert, "RecipientCountry", None) or "").strip() or "Unknown Country"
        elif group_by == "cert_type":
            return (getattr(cert, "IssuingBody", None) or "").strip() or "International Standards"
        return "Uncategorized"

    distinct = sorted({get_value(c) for c in all_certs if c})
    return {"options": distinct}


@router.get("/")
def export_certificates(
    group_by: str = "airport",
    filter_values: Optional[str] = None,
    db: Session = Depends(get_db),
):
    """
    Comprehensive Export Logic:
    1. Extracts/Groups certificates by selected profile.
    2. Builds 'Certificate_Register.xlsx' with summary and detailed sheets.
    3. Maps internal columns to 55+ human-readable headers.
    4. Packages everything into a ZIP with sub-folders for associated PDFs.
    """
    GROUP_FIELD_MAP = {
        "airport": "ReceivingPointAddress",
        "country": "RecipientCountry",
        "cert_type": "IssuingBody",
    }

    if group_by not in GROUP_FIELD_MAP:
        raise HTTPException(status_code=400, detail=f"Unsupported grouping: {group_by}")

    all_certs = db.query(db_models.Certificate).all()
    if not all_certs:
        raise HTTPException(status_code=404, detail="No certificates found to export.")

    def get_group_value(cert) -> str:
        if group_by == "airport":
            raw = getattr(cert, "ReceivingPointAddress", None) or ""
            match = re.search(r'\b([A-Z]{3})\b', str(raw))
            return match.group(1) if match else (str(raw).strip() or "General Delivery")
        elif group_by == "country":
            return (getattr(cert, "RecipientCountry", None) or "").strip() or "Unknown Country"
        elif group_by == "cert_type":
            return (getattr(cert, "IssuingBody", None) or "").strip() or "International Standards"
        return "Uncategorized"

    # ── Grouping ─────────────────────────────────────────────────────────────
    from collections import defaultdict
    groups = defaultdict(list)
    for cert in all_certs:
        key = get_group_value(cert)
        groups[key].append(cert)

    # Apply whitelist filter if provided
    if filter_values:
        allowed = {v.strip() for v in filter_values.split(",") if v.strip()}
        groups = {k: v for k, v in groups.items() if k in allowed}

    if not groups:
        raise HTTPException(status_code=404, detail="Filter returned no results.")

    # ── Field Mapping (55+ Human-Readable Headers) ───────────────────────────
    HEADER_MAP = {
        "CertificateID": "Certificate ID / PoS Number",
        "BatchNo": "Batch / Certificate Number",
        "IssueDate": "System Import Date",
        "DateOfIssuance": "Date of Issuance (on Certificate)",
        "ContractNumber": "Contract Number",
        "SupplierName": "Supplier Name",
        "SupplierAddress": "Supplier Dispatch Address",
        "SupplierCountry": "Supplier Country",
        "SupplierCertSystem": "Certification System (SCS)",
        "CertNumber": "Recipient Certificate No",
        "RecipientName": "Recipient Entity",
        "RecipientAddress": "Recipient Headquarters",
        "RecipientCountry": "Recipient Country",
        "DispatchPointAddress": "Dispatch Point Location",
        "ReceivingPointAddress": "Receiving Point Location (Airport)",
        "DateOfDispatch": "Date of Dispatch",
        "ProductType": "Product Specification",
        "RawMaterialType": "Raw Material / Feedstock Type",
        "CountryOfRawMaterialOrigin": "Raw Material Origin",
        "CountryOfBiofuelProduction": "Biofuel Production Country",
        "StartDateOfBiofuelUse": "Commencement of Use",
        "AdditionalInformation": "Additional Regulatory Notes",
        "CertifiedQuantityMT": "Certified Quantity (MT)",
        "CertifiedQuantityM3": "Certified Quantity (m3)",
        "QuantitySource": "Quantity Capture Unit",
        "ConversionFactor": "Applied Conversion Factor",
        "EnergyContentMJ": "Total Energy Content (MJ)",
        "TotalGHGEmissions": "Total GHG Emissions (gCO2eq/MJ)",
        "EUREDCompliant": "EU RED Compliance Status",
        "ISCCCompliant": "ISCC Compliance Status",
        "ChainOfCustody": "Chain of Custody Model",
        "ComplyWithArt29RED3": "RED III Art 29 Compliance",
        "CultivatedAsIntermediateCrop": "Intermediate Crop Status",
        "LowILUCRisk": "Low ILUC Risk Status",
        "MeetsDefinitionOfWaste": "Waste/Residue Definition Status",
        "PermitNumberWaste": "Waste Collection Permit No",
        "SupportForProduction": "Public Production Support",
        "SupportScheme": "Incentive / Support Scheme Name",
        "DefaultRED3Applied": "Default RED III Values Used",
        "Eec": "eec - Extraction / Cultivation",
        "El": "el - Land Use Change",
        "Ep": "ep - Processing Emissions",
        "Etd": "etd - Transport / Distribution",
        "Eu": "eu - End-Use Emissions",
        "Esca": "esca - Soil Carbon Accumulation",
        "Eccs": "eccs - Carbon Capture / Storage",
        "Eccr": "eccr - Carbon Capture / Replacement",
        "EUnit": "GHG Reporting Unit",
        "ESCASavings": "ESCA Savings Percentage",
        "NUTS2Area": "NUTS2 Cultivation Region",
        "AllocatedToHeat": "Emissions Allocated to Heat",
        "AllocatedToElectricity": "Emissions Allocated to Electricity",
        "Transport": "Transport / Fuel Sector",
        "ElectricityProduction": "Renewable Electricity Prod",
        "ElectricityOutermost": "OR Region Production",
        "HeatingAndCooling": "Heating/Cooling Application",
        "CoalSubstitution": "Coal Substitution Savings",
        "FSS": "Food Security Standard (FSS)",
        "EUDR": "EU Deforestation Regulation (EUDR)",
        "NonGMOFood": "Non-GMO Food/Feed Status",
        "NonGMOTechnical": "Non-GMO Technical Status",
        "Others": "Miscellaneous / Catchall Data",
        "FileLink": "Source Digital Archive Link",
    }
    INTERNAL_KEYS = list(HEADER_MAP.keys())
    HUMAN_HEADERS = ["Category (Profile Group)"] + list(HEADER_MAP.values())

    # ── Excel Generation ─────────────────────────────────────────────────────
    wb = openpyxl.Workbook()
    ws_summary = wb.active
    ws_summary.title = "Export Summary"
    ws_summary.append(["Grouping Variable", "Certificate Count", "Total Certified Volume (mt)"])
    
    # Styled Excel would be nice, but keeping it simple for reliability
    for group_name, certs in sorted(groups.items()):
        total_mt = sum(float(getattr(c, "CertifiedQuantityMT") or getattr(c, "CertifiedVolume") or 0) for c in certs)
        ws_summary.append([str(group_name), len(certs), round(total_mt, 3)])

    for group_name, certs in sorted(groups.items()):
        # Sheet naming sanitation
        sn = str(group_name).strip() or "General"
        safe_name = re.sub(r'[\\/*?:\[\]]', '_', sn)[:31]
        ws = wb.create_sheet(title=safe_name)
        ws.append(HUMAN_HEADERS)
        for cert in certs:
            row_data = [str(group_name)]
            for key in INTERNAL_KEYS:
                val = getattr(cert, key, None)
                if isinstance(val, (int, float)):
                    row_data.append(val)
                else:
                    row_data.append(str(val) if val is not None else "")
            ws.append(row_data)

    excel_buf = io.BytesIO()
    wb.save(excel_buf)
    
    # ── ZIP Packaging ───────────────────────────────────────────────────────
    zip_buf = io.BytesIO()
    with zipfile.ZipFile(zip_buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        # Add the Excel Register
        zf.writestr("Certificate_Register.xlsx", excel_buf.getvalue())
        
        # Add associated PDFs in sub-folders
        for group_name, certs in sorted(groups.items()):
            fn = str(group_name).strip() or "General"
            folder_name = re.sub(r'[\\/*?:()&\[\] ]', '_', fn)
            for cert in certs:
                if not cert.FileLink:
                    continue
                
                # Retrieve content
                file_data: Optional[bytes] = None
                filename = os.path.basename(cert.FileLink)
                
                if cert.FileLink.startswith("s3://"):
                    s3_key = _s3.key_from_s3_url(cert.FileLink)
                    if s3_key:
                        try:
                            file_data = _s3.download_fileobj(s3_key)
                        except Exception:
                            logger.error("Failed to download S3 file: %s", cert.FileLink)
                elif os.path.exists(cert.FileLink):
                    try:
                        with open(cert.FileLink, "rb") as f:
                            file_data = f.read()
                    except (OSError, IOError):
                        logger.error("Failed to read local file: %s", cert.FileLink)

                if file_data:
                    arcname = f"{folder_name}/{filename}"
                    zf.writestr(arcname, file_data)

    zip_buf.seek(0)
    filename_stamp = group_by.upper()
    return StreamingResponse(
        zip_buf,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="SAF_AUDIT_EXPORT_{filename_stamp}.zip"'},
    )
