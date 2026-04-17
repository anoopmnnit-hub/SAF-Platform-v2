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

# Security: Protected by JWT
router = APIRouter(dependencies=[Depends(get_current_user)])

# Lazy S3 client
from app.utils.s3 import S3Client as _S3Client
_s3 = _S3Client()

def get_cert_group_value(cert, group_by: str) -> str:
    """Extract the grouping value based on the selected profile."""
    if group_by == "airport":
        raw = str(getattr(cert, "ReceivingPointAddress", "") or "").strip()
        
        # 1. Look for explicit 3-letter IATA codes (e.g., LHR, (FRA))
        match = re.search(r'\(?([A-Z]{3})\)?', raw)
        if match:
            return match.group(1)
            
        # 2. Heuristic mapping for common cities/airports without codes in the address
        # Added 'Hannover' -> 'HAJ' as requested by the user
        lookups = {
            "Hannover": "HAJ",
            "Frankfurt": "FRA",
            "Munich": "MUC",
            "Berlin": "BER",
            "London": "LHR",
            "Paris": "CDG",
            "Amsterdam": "AMS",
            "Brussels": "BRU",
            "Madrid": "MAD",
            "Vienna": "VIE",
        }
        for city, code in lookups.items():
            if city.lower() in raw.lower():
                return code
                
        return raw if raw else "General Destination"
        
    elif group_by == "country":
        val = (getattr(cert, "RecipientCountry", "") or "").strip()
        if not val:
            val = (getattr(cert, "SupplierCountry", "") or "").strip()
        return val if val else "Global/Unspecified"
        
    elif group_by == "cert_type":
        val = (getattr(cert, "SupplierCertSystem", "") or "").strip()
        if not val:
            val = (getattr(cert, "IssuingBody", "") or "").strip()
        return val if val else "International Standards"
        
    return "Uncategorized"

@router.get("/options")
@router.get("/options/")
def get_export_options(
    group_by: str = "airport",
    db: Session = Depends(get_db),
):
    """Return distinct group values for filtering the export portal."""
    all_certs = db.query(db_models.Certificate).all()
    distinct = sorted({get_cert_group_value(c, group_by) for c in all_certs if c})
    return {"options": distinct}

@router.get("/")
@router.get("")
def export_certificates(
    group_by: str = "airport",
    filter_values: Optional[str] = None,
    db: Session = Depends(get_db),
):
    """Generate the complete audit bundle (Excel register + PDFs in ZIP)."""
    all_certs = db.query(db_models.Certificate).all()
    if not all_certs:
        raise HTTPException(status_code=404, detail="No certificates available for export.")

    from collections import defaultdict
    groups = defaultdict(list)
    for cert in all_certs:
        key = get_cert_group_value(cert, group_by)
        groups[key].append(cert)

    if filter_values:
        allowed = {v.strip() for v in filter_values.split(",") if v.strip()}
        groups = {k: v for k, v in groups.items() if k in allowed}

    if not groups:
        raise HTTPException(status_code=404, detail="Selected filters returned no records.")

    # Headers and Mapping (55+ fields)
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
        "MT_Source": "MT Source",
        "CertifiedQuantityM3": "Certified Quantity (m3)",
        "M3_Source": "M3 Source",
        "QuantitySource": "Internal Quantity Tag (Debug)",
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

    wb = openpyxl.Workbook()
    ws_summary = wb.active
    ws_summary.title = "Export Summary"
    ws_summary.append(["Grouping Variable", "Certificate Count", "Total Certified Volume (mt)"])
    for group_name, certs in sorted(groups.items()):
        total_mt = sum(float(getattr(c, "CertifiedQuantityMT") or getattr(c, "CertifiedVolume") or 0) for c in certs)
        ws_summary.append([str(group_name), len(certs), round(total_mt, 3)])

    for group_name, certs in sorted(groups.items()):
        sn = str(group_name).strip() or "General"
        safe_name = re.sub(r'[\\/*?:\[\]]', '_', sn)[:31]
        ws = wb.create_sheet(title=safe_name)
        ws.append(HUMAN_HEADERS)
        for cert in certs:
            row_data = [str(group_name)]
            
            # Derive MT/M3 Sources
            qs = getattr(cert, "QuantitySource", "") or ""
            is_pdf = qs.startswith("pdf_")
            base_qs = qs.replace("pdf_", "").replace("man_", "")
            mt_is_pri = base_qs == "both" or base_qs == "mt"
            m3_is_pri = base_qs == "both" or base_qs == "m3"
            
            derived = {
                "MT_Source": (( "PDF" if is_pdf else "MANUAL" ) if mt_is_pri else "CALC") if qs else "N/A",
                "M3_Source": (( "PDF" if is_pdf else "MANUAL" ) if m3_is_pri else "CALC") if qs else "N/A"
            }

            for key in INTERNAL_KEYS:
                if key in derived:
                    row_data.append(derived[key])
                else:
                    val = getattr(cert, key, None)
                    if isinstance(val, (int, float)):
                        row_data.append(val)
                    else:
                        row_data.append(str(val) if val is not None else "")
            ws.append(row_data)

    excel_buf = io.BytesIO()
    wb.save(excel_buf)
    
    zip_buf = io.BytesIO()
    with zipfile.ZipFile(zip_buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("Certificate_Register.xlsx", excel_buf.getvalue())
        for group_name, certs in sorted(groups.items()):
            fn = str(group_name).strip() or "General"
            folder_name = re.sub(r'[\\/*?:()&\[\] ]', '_', fn)
            for cert in certs:
                if not cert.FileLink:
                    continue
                filename = os.path.basename(cert.FileLink)
                arcname = f"{folder_name}/{filename}"
                content: Optional[bytes] = None
                if cert.FileLink.startswith("s3://"):
                    s3_key = _s3.key_from_s3_url(cert.FileLink)
                    if s3_key:
                        try: content = _s3.download_fileobj(s3_key)
                        except: pass
                elif os.path.exists(cert.FileLink):
                    try:
                        with open(cert.FileLink, "rb") as f: content = f.read()
                    except: pass
                if content:
                    zf.writestr(arcname, content)

    zip_buf.seek(0)
    filename_stamp = group_by.upper()
    return StreamingResponse(
        zip_buf,
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="SAF_EXPORT_{filename_stamp}.zip"'},
    )
