from typing import List, Optional
from datetime import date
import os
import shutil
import traceback
from datetime import datetime
import json
import re
import base64
import io
import pdfplumber

from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, BackgroundTasks
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session
from sqlalchemy import func

from app.db import models
from app.db.session import get_db, SessionLocal
from app.schemas import CertificateCreate, CertificateRead
from app.schemas.contracts import UploadLogRead, UploadLogDetails, AsyncUploadResponse
from app.schemas.pagination import PaginatedResponse

router = APIRouter()

UPLOAD_DIR = "uploads/certificates"
os.makedirs(UPLOAD_DIR, exist_ok=True)

# Vision models tried first — produce best results when enough RAM is available
OLLAMA_VISION_MODELS = ["minicpm-v", "qwen2.5vl:3b", "qwen2.5vl:7b"]
# Text LLM fallback — lighter on RAM, uses pdfplumber-extracted text
OLLAMA_TEXT_MODELS = ["qwen2.5:3b", "qwen2.5:7b"]

# Strict JSON schema description injected into the prompt
EXTRACTION_PROMPT = """ROLE
You are an expert data extractor for ISCC EU / RED III Proof of Sustainability (PoS) documents.
Your job: produce an accurate, auditready structured output for Excel—no guessing.

INPUT
You will receive an ISCC EU PoS PDF (v4.0+; RED III). The PDF may contain checkboxes, free text, numbers, dates, and percentage values with comma decimals.

CRITICAL RULES
1) Sourceoftruth: Only extract what is explicitly present in the PoS. Do NOT guess or infer.
2) "N/A": If the document explicitly shows N/A, return the string "N/A".
3) Empty: If a field exists but is not filled and has no Yes/No checkbox context, return an empty string "".
4) Dates: Preserve the date format exactly as printed (e.g., 24/02/2026).
5) Address substitution:
   - If the Dispatch Address has a "same as supplier" checkbox ticked -> set Dispatch Point Address = Supplier Address.
   - If the Receiving Address has a "same as recipient" checkbox ticked -> set Receiving Point Address = Recipient Address.
6) Quantity & Unit handling (SAF):
   - Determine the certified quantity unit from the unit tick box next to the value (mt, m³, metric tons) OR the unit printed next to the number if boxes are unticked.
   - Conversion rule for Sustainable Aviation Fuel: 1 metric ton = 1.25 m³ (exact).
   - Always output BOTH: "Certified Quantity (mt)" and "Certified Quantity (m3)".
     - If the PoS quantity is in mt, copy mt and compute m3 = mt * 1.25.
     - If the PoS quantity is in m³, copy m3 and compute mt = m3 / 1.25.
7) GHG components and savings:
   - Eec, El, Ep, Etd, Eu, Esca, Eccs, Eccr, and total E (with unit string).
   - "Allocated to heat (gCO2eq/MJ heat)" and "Allocated to electricity (gCO2eq/MJ electricity)" are small numeric allocation values (e.g., 2 and 1). Do NOT confuse these with percentage savings.
   - "Electricity Production" is the **GHG emission saving percentage** for "Bioliquids/Biomass fuels for the production of electricity". It is NOT the same as "Allocated to electricity". If a value like "1" appears near allocations, do NOT place it into "Electricity Production". Use the % (e.g., 99,5) shown in the savings area.
8) Checkbox logic (Yes/No fields):
   - If a field shows two checkboxes (Yes and No):
       - If "Yes" is ticked -> return "Yes".
       - If "No" is ticked -> return "No".
       - If neither is ticked -> return "" (empty).
   - If a field shows only a single checkbox (no paired No):
       - Ticked -> "Yes"
       - Not ticked -> "" (empty)
9) Voluntary addons (FSS, EUDR, NonGMO Food, NonGMO Technical):
   - Apply checkbox logic strictly. If not ticked -> return "".
10) Percent formatting:
   - For all savings percentages (Transport, Electricity Production, Electricity Outermost, Heating and Cooling, Coal Substitution) return **comma decimals** as printed, e.g., 74,5 (not 74.5 and do not append "%").
11) Output integrity checks (apply before returning):
   - "Electricity Production" must be a commadecimal percentage (e.g., 99,5), not the allocation "1".
   - "Allocated to electricity (gCO2eq/MJ electricity)" must be the small allocation number (often "1"), not a percentage.
   - If both "Yes" and "No" appear ticked (rare), prioritize "Yes".
   - Do not invent a value if the PoS is silent—leave it "" (or N/A if printed).

OUTPUT SCHEMA (column order)
Return results in this exact column order. First, return as a single JSON object with these keys. Second, return a single CSV row (commaseparated) following the same order. Use quotes where needed so commadecimals do not break CSV columns.

1. PoS Number
2. Date of Issuance
3. Contract Number
4. Supplier Name
5. Supplier Address
6. Supplier Certification System
7. Certificate Number
8. Recipient Name
9. Recipient Address
10. Dispatch Point Address
11. Receiving Point Address
12. Date of Dispatch
13. Product Type
14. Raw Material Type
15. Additional Information
16. Country of Raw Material Origin
17. Country of Biofuel Production
18. Start date of biofuel use
19. Certified Quantity (mt)
20. Certified Quantity (m3)
21. Energy Content (MJ)
22. Total GHG Emissions (gCO2eq/MJ)
23. EU RED Compliant
24. ISCC Compliant
25. Chain of Custody
26. Comply with Art 29/RED3
27. Cultivated as intermediate Crop
28. Low ILUC Risk
29. Meets definition of waste
30. Permit number waste
31. Support for production
32. Support Scheme
33. Default RED 3 applied
34. Eec
35. El
36. Ep
37. Etd
38. Eu
39. Esca
40. Eccs
41. Eccr
42. E Unit
43. ESCA Savings
44. NUTS2 Area
45. Allocated to heat (gCO2eq/MJ heat)
46. Allocated to electricity (gCO2eq/MJ electricity)
47. Transport
48. Electricity Production
49. Electricity Outermost
50. Heating and Cooling
51. Coal Substitution
52. FSS
53. EUDR
54. Non-GMO Food
55. Non-GMO Technical

RETURN FORMAT
1) JSON — exactly one object with all keys above (even if some values are "" or "N/A").
2) CSV — exactly one line in the exact column order above. Use quotes around values containing commas (e.g., "74,5").

NOTES
- Do not include units in numeric fields except:
  - "E Unit" keeps its text (e.g., "24 gCO2eq/MJ").
  - Allocation headers already carry units; the values are pure numbers (e.g., 2 and 1).
- For addresses, keep the full address lines exactly as printed (one line each).
- For "Chain of Custody", return the text (e.g., "Mass balance").
- If "ESCA not applied" is printed, set ESCA Savings = "ESCA not applied".
"""


def parse_date(date_str: str) -> date:
    try:
        from dateutil import parser

        return parser.parse(date_str).date()
    except:
        return datetime.today().date()


def _parse_llm_json(raw_response: str) -> dict:
    """Parse and clean JSON from an LLM response, handling markdown fences."""
    cleaned = raw_response.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    json_match = re.search(r"\{[\s\S]+\}", cleaned)
    if json_match:
        cleaned = json_match.group(0)
    return json.loads(cleaned)


def _extract_with_gemini(file_path: str) -> dict:
    from google import genai
    from google.genai import types

    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        raise ValueError("GEMINI_API_KEY environment variable is not set")

    client = genai.Client(api_key=api_key)
    print(f"[Certificates] Uploading {file_path} to Gemini API...")

    uploaded_file = client.files.upload(
        file=file_path, config={"display_name": os.path.basename(file_path)}
    )

    try:
        print("[Certificates] Generating content with gemini-2.5-flash...")
        response = client.models.generate_content(
            model="gemini-2.5-flash",
            contents=[uploaded_file, EXTRACTION_PROMPT],
            config=types.GenerateContentConfig(temperature=0.0),
        )

        raw = response.text.strip()
        print(f"[Certificates] Gemini API raw output:\n{raw[:400]}")
        result = _parse_llm_json(raw)
        result["_model_used"] = "gemini-2.5-flash"
    finally:
        try:
            client.files.delete(name=uploaded_file.name)
        except Exception as e:
            print(f"[Certificates] Could not delete file from Gemini: {e}")

    return result


def _extract_with_ollama(file_path: str) -> dict:
    """
    3-stage extraction pipeline:
      Stage 1 (Vision LLM):   Render PDF pages to PNG images → pass to qwen2.5vl vision model.
      Stage 2 (Text LLM):     If vision OOM/fails → pdfplumber text → qwen2.5 text model.
      Raises RuntimeError if all LLM stages fail (caller falls back to regex).
    """
    import ollama

    # ── Stage 1: Vision LLM ──────────────────────────────────────────────────
    # Render PDF pages to in-memory images
    images = []
    vision_errors = []
    try:
        from pdf2image import convert_from_path

        images = convert_from_path(file_path, dpi=200, first_page=1, last_page=2)
        print(f"[Certificates] pdf2image rendered {len(images)} page(s)")
    except Exception as img_err:
        print(f"[Certificates] pdf2image failed ({img_err}), using pdfplumber renders")
        with pdfplumber.open(file_path) as pdf:
            for page in pdf.pages[:2]:
                images.append(page.to_image(resolution=200).original)

    if images:
        image_b64_list = []
        for img in images:
            buf = io.BytesIO()
            img.save(buf, format="PNG")
            image_b64_list.append(base64.b64encode(buf.getvalue()).decode("utf-8"))

        for model_name in OLLAMA_VISION_MODELS:
            try:
                print(f"[Certificates] Vision stage — trying: {model_name}")
                response = ollama.chat(
                    model=model_name,
                    messages=[
                        {
                            "role": "user",
                            "content": EXTRACTION_PROMPT,
                            "images": image_b64_list,
                        }
                    ],
                    options={"temperature": 0.0},
                )
                raw = response["message"]["content"].strip()
                print(f"[Certificates] Vision raw output ({model_name}):\n{raw[:400]}")
                result = _parse_llm_json(raw)
                result["_model_used"] = model_name
                print(f"[Certificates] ✅ Vision extraction OK with {model_name}")
                return result
            except Exception as e:
                print(f"[Certificates] ❌ Vision model {model_name} failed: {e}")
                vision_errors.append(f"{model_name}: {str(e)}")
                continue
    else:
        print("[Certificates] No page images rendered — skipping vision stage")
        vision_errors.append("No page images rendered")

    # ── Stage 2: Text LLM fallback ───────────────────────────────────────────
    print("[Certificates] Falling back to text LLM extraction")
    pdf_text = ""
    with pdfplumber.open(file_path) as pdf:
        for page in pdf.pages[:3]:
            t = page.extract_text()
            if t:
                pdf_text += t + "\n"

    if not pdf_text.strip():
        raise ValueError("No text could be extracted from PDF for text LLM")

    print(f"[Certificates] Extracted {len(pdf_text)} chars for text LLM")
    user_prompt = f"""{EXTRACTION_PROMPT}

Here is the text extracted from the certificate document:
---
{pdf_text[:4000]}
---
Return ONLY the JSON object. No markdown fences, no explanation."""

    last_error = None
    for model_name in OLLAMA_TEXT_MODELS:
        try:
            print(f"[Certificates] Text LLM stage — trying: {model_name}")
            response = ollama.chat(
                model=model_name,
                messages=[{"role": "user", "content": user_prompt}],
                options={"temperature": 0.0},
            )
            raw = response["message"]["content"].strip()
            print(f"[Certificates] Text LLM raw output ({model_name}):\n{raw[:400]}")
            result = _parse_llm_json(raw)
            result["_model_used"] = f"{model_name} (text-fallback)"
            if vision_errors:
                result["_vision_fallback_reasons"] = vision_errors
            print(f"[Certificates] ✅ Text LLM extraction OK with {model_name}")
            return result
        except Exception as e:
            print(f"[Certificates] ❌ Text model {model_name} failed: {e}")
            last_error = e
            continue

    raise RuntimeError(f"All LLM stages failed. Last error: {last_error}")


def _extract_with_regex_fallback(file_path: str) -> dict:
    """Regex-based fallback extraction using pdfplumber text."""
    text: str = ""
    with pdfplumber.open(file_path) as pdf:
        for page in pdf.pages[:3]:
            extracted = page.extract_text()
            if extracted:
                text += str(extracted) + "\n"
    text = str(text)

    cert_id_match = re.search(
        r"Unique\s*(?:Number|No\.?)\s*(?:of\s*the\s*(?:PoS|Sustainability\s*Declaration))?[\s:]*([A-Za-z0-9\-]+)",
        text,
        re.IGNORECASE,
    )
    batch_no_match = re.search(
        r"Certificate\s*Number[\s:]*([A-Za-z0-9\-]+)", text, re.IGNORECASE
    )
    vol_match = re.search(r"(?:Quantity|Volume)[\s:]*([\d\.,]+)", text, re.IGNORECASE)
    feedstock_match = re.search(
        r"(?:Type\s*of\s*Raw\s*Material|Type\s*of\s*product)[\s:]*([A-Za-z\s\(\)]+)",
        text,
        re.IGNORECASE,
    )
    pathway_match = re.search(
        r"Product\s*specification[\s:]*([A-Za-z\s\(\)]+)", text, re.IGNORECASE
    )
    ghg_match = re.search(
        r"Energy\s*content\s*\(MJ\)[\s:]*([\d\.,]+)", text, re.IGNORECASE
    )
    origin_match = re.search(
        r"Country\s*of\s*[Oo]rigin.*?[\s:]*([A-Za-z\s]+)",
        text,
        re.IGNORECASE | re.DOTALL,
    )
    date_match = re.search(
        r"Date\s*of\s*[Ii]ssuance.*?[\s:]*([\d\-/]+|[A-Za-z]+\s+\d{1,2},?\s+\d{4})",
        text,
        re.IGNORECASE,
    )

    issuer = "Unknown"
    if "ISCC EU" in text:
        issuer = "ISCC EU"
    elif "ISCC PLUS" in text:
        issuer = "ISCC PLUS"

    cert_id = str(cert_id_match.group(1).strip()) if cert_id_match else None
    batch_no = str(batch_no_match.group(1).strip()) if batch_no_match else None

    try:
        vol = float(vol_match.group(1).replace(",", "")) if vol_match else None
    except:
        vol = None

    try:
        ghg = float(ghg_match.group(1).replace(",", "")) if ghg_match else None
    except:
        ghg = None

    feedstock = (
        str(feedstock_match.group(1).strip().split("\n")[0])
        if feedstock_match
        else None
    )
    pathway = (
        str(pathway_match.group(1).strip().split("\n")[0]) if pathway_match else None
    )
    origin = str(origin_match.group(1).strip().split("\n")[0]) if origin_match else None
    if origin and origin.lower().startswith("of the"):
        origin = None

    issue_date_str = None
    if date_match:
        try:
            issue_date_str = parse_date(str(date_match.group(1).strip())).isoformat()
        except:
            pass

    return {
        "UniqueNumber": cert_id,
        "CertificateNumber": batch_no,
        "IssuanceDate": issue_date_str,
        "Quantity": vol,
        "QuantityUnit": None,
        "FeedstockType": feedstock,
        "ProductSpecification": pathway,
        "EnergyContent_MJ": ghg,
        "CountryOfOrigin": origin,
        "IssuingSystem": issuer,
        "SupplierName": None,
        "RecipientName": None,
        "GHGSavings_Percent": None,
        "Raw_Text_Preview": text[:500],
        "_extraction_method": "regex_fallback",
    }


def process_certificate_upload_task(log_id: int, file_path: str):
    db: Session = SessionLocal()
    log = (
        db.query(models.FileUploadLog).filter(models.FileUploadLog.id == log_id).first()
    )
    if not log:
        db.close()
        return

    log.status = "PROCESSING"
    db.commit()

    successful = []
    skipped = []
    errors = []

    try:
        parsed_json = {}
        extraction_method = "unknown"
        llm_provider = os.getenv("LLM_PROVIDER", "ollama").lower()

        try:
            if llm_provider == "gemini":
                parsed_json = _extract_with_gemini(file_path)
                parsed_json["_extraction_method"] = "gemini_api"
                extraction_method = "Gemini API (gemini-2.5-flash)"
                print(f"[Certificates] Gemini extraction succeeded for {file_path}")
            else:
                parsed_json = _extract_with_ollama(file_path)
                model_used = parsed_json.get("_model_used", "ollama_unknown")
                parsed_json["_extraction_method"] = (
                    "ollama_vision" if "vl" in model_used.lower() else "ollama_text"
                )
                extraction_method = f"Ollama LLM ({model_used})"
                print(
                    f"[Certificates] Ollama extraction succeeded for {file_path} using {model_used}"
                )
        except Exception as api_err:
            print(
                f"[Certificates] AI extraction failed ({api_err}), using regex fallback"
            )
            parsed_json = _extract_with_regex_fallback(file_path)
            extraction_method = "regex_fallback"

        # --- Map extracted fields to DB model ---
        cert_id = str(
            parsed_json.get("PoS Number")
            or parsed_json.get("UniqueNumber")
            or f"CERT-PDF-{datetime.now().strftime('%H%M%S')}"
        )
        batch_no = str(
            parsed_json.get("Certificate Number")
            or parsed_json.get("CertificateNumber")
            or f"BATCH-{datetime.now().strftime('%H%M%S')}"
        )

        try:
            # First try Certified Quantity (mt), then fall back to old Quantity
            q_val = (
                parsed_json.get("Certified Quantity (mt)")
                or parsed_json.get("Quantity")
                or 0.0
            )
            # Some returns might include strings with commas like "1,000.5"
            if isinstance(q_val, str):
                q_val = q_val.replace(",", "")
            vol = float(q_val)
        except:
            vol = 0.0

        try:
            ghg_val = (
                parsed_json.get("Total GHG Emissions (gCO2eq/MJ)")
                or parsed_json.get("EnergyContent_MJ")
                or 0.0
            )
            if isinstance(ghg_val, str):
                ghg_val = ghg_val.replace(",", "")
            ghg = float(ghg_val)
        except:
            ghg = 0.0

        feedstock = str(
            parsed_json.get("Raw Material Type")
            or parsed_json.get("FeedstockType")
            or "Unknown"
        )[:50]
        pathway = str(
            parsed_json.get("Product Type")
            or parsed_json.get("ProductSpecification")
            or "Unknown"
        )[:50]
        origin = str(
            parsed_json.get("Country of Raw Material Origin")
            or parsed_json.get("CountryOfOrigin")
            or "Unknown"
        )[:50]
        issuer = str(
            parsed_json.get("Supplier Certification System")
            or parsed_json.get("IssuingSystem")
            or "Unknown"
        )

        issue_date = datetime.today().date()
        date_str = parsed_json.get("Date of Issuance") or parsed_json.get(
            "IssuanceDate"
        )
        if date_str:
            try:
                issue_date = parse_date(str(date_str))
            except:
                pass

        # --- Check for duplicates ---
        existing = (
            db.query(models.Certificate)
            .filter(models.Certificate.CertificateID == cert_id)
            .first()
        )
        if existing:
            skipped.append(
                {
                    "row": 1,
                    "id": cert_id,
                    "reason": "Certificate ID already exists",
                    "extracted_data": parsed_json,
                }
            )
        else:
            new_cert = models.Certificate(
                CertificateID=cert_id,
                BatchNo=batch_no,
                CertifiedVolume=vol,
                Feedstock=feedstock,
                Pathway=pathway,
                GHGIntensity=ghg,
                CountryOfOrigin=origin,
                IssuingBody=issuer,
                IssueDate=issue_date,
                FileLink=str(file_path),
            )
            db.add(new_cert)
            db.commit()
            successful.append({"row": 1, "id": cert_id, "extracted_data": parsed_json})

        log.status = "COMPLETED"
        log.summary = f"Processed 1 PDF via {extraction_method}. {len(successful)} successful, {len(skipped)} skipped, {len(errors)} errors."

    except Exception as e:
        db.rollback()
        log.status = "FAILED"
        log.summary = f"System error reading PDF: {str(e)}"
        print(f"PDF processing failed: {traceback.format_exc()}")
        errors.append({"row": 0, "id": "PDF_FILE", "error": str(e)})

    log.details = {
        "message": log.summary,
        "successful": successful,
        "skipped": skipped,
        "errors": errors,
    }
    db.commit()
    db.close()


@router.post("/upload", response_model=AsyncUploadResponse, status_code=202)
async def upload_certificates_async(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """Upload a PDF certificate and process it synchronously or asynchronously."""
    if not file.filename.endswith((".pdf", ".PDF")):
        raise HTTPException(
            status_code=400, detail="Only PDF files are supported for Certificates."
        )

    today_dir = os.path.join(UPLOAD_DIR, datetime.today().strftime("%Y-%m-%d"))
    os.makedirs(today_dir, exist_ok=True)

    safe_filename = file.filename.replace(" ", "_").replace("/", "")
    file_path = os.path.join(today_dir, safe_filename)

    with open(file_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)

    new_log = models.FileUploadLog(
        filename=file.filename, file_path=file_path, status="PENDING"
    )
    db.add(new_log)
    db.commit()
    db.refresh(new_log)

    background_tasks.add_task(process_certificate_upload_task, new_log.id, file_path)

    return AsyncUploadResponse(
        log_id=new_log.id,
        message="File uploaded successfully. Processing in background.",
        status="PENDING",
    )


@router.get("/upload-logs", response_model=PaginatedResponse[UploadLogRead])
def list_upload_logs(
    page: int = 1,
    size: int = 10,
    date_start: Optional[date] = None,
    date_end: Optional[date] = None,
    status: Optional[str] = None,
    has_errors: Optional[bool] = None,
    has_skipped: Optional[bool] = None,
    has_successful: Optional[bool] = None,
    db: Session = Depends(get_db),
):
    """List recent file upload logs for certificates only."""
    query = db.query(models.FileUploadLog).filter(
        models.FileUploadLog.file_path.contains("certificates")
    )

    if date_start:
        query = query.filter(func.date(models.FileUploadLog.timestamp) >= date_start)
    if date_end:
        query = query.filter(func.date(models.FileUploadLog.timestamp) <= date_end)
    if status:
        query = query.filter(models.FileUploadLog.status == status)

    if has_errors is True:
        query = query.filter(~models.FileUploadLog.summary.ilike("% 0 errors."))

    if has_skipped is True:
        query = query.filter(~models.FileUploadLog.summary.ilike("% 0 skipped%"))

    if has_successful is True:
        query = query.filter(~models.FileUploadLog.summary.ilike("% 0 successful%"))

    total = query.count()
    logs = (
        query.order_by(models.FileUploadLog.timestamp.desc())
        .offset((page - 1) * size)
        .limit(size)
        .all()
    )
    return PaginatedResponse(items=logs, total=total, page=page, size=size)


@router.get("/upload-logs/{log_id}", response_model=UploadLogDetails)
def get_upload_status(log_id: int, db: Session = Depends(get_db)):
    """Get the details of a specific certificate upload log."""
    log = (
        db.query(models.FileUploadLog).filter(models.FileUploadLog.id == log_id).first()
    )
    if not log:
        raise HTTPException(status_code=404, detail="Upload log not found")
    return log


@router.get("/upload-logs/{log_id}/download")
def download_upload_file(log_id: int, db: Session = Depends(get_db)):
    log = (
        db.query(models.FileUploadLog).filter(models.FileUploadLog.id == log_id).first()
    )
    if not log or not os.path.exists(log.file_path):
        raise HTTPException(status_code=404, detail="File not found")
    return FileResponse(path=log.file_path, filename=log.filename)


@router.get("/upload-logs/{log_id}/view")
def view_upload_file(log_id: int, db: Session = Depends(get_db)):
    log = (
        db.query(models.FileUploadLog).filter(models.FileUploadLog.id == log_id).first()
    )
    if not log or not os.path.exists(log.file_path):
        raise HTTPException(status_code=404, detail="File not found")

    return FileResponse(
        path=log.file_path,
        media_type="application/pdf",
        content_disposition_type="inline",
        filename=log.filename,
    )


@router.delete("/upload-logs/{log_id}", status_code=200)
def delete_upload_log(
    log_id: int, delete_record: bool = False, db: Session = Depends(get_db)
):
    """
    Delete an upload log entry and its PDF file from disk.
    If delete_record=true, also deletes the associated certificate DB record.
    """
    log = (
        db.query(models.FileUploadLog).filter(models.FileUploadLog.id == log_id).first()
    )
    if not log:
        raise HTTPException(status_code=404, detail="Upload log not found")

    deleted_cert = False
    deleted_file = False

    # Optionally delete the associated Certificate record from DB
    if delete_record:
        # Find associated cert via FileLink or by matching CertificateID from log details
        cert_deleted_count = 0
        if log.file_path:
            certs = (
                db.query(models.Certificate)
                .filter(models.Certificate.FileLink == log.file_path)
                .all()
            )
            for cert in certs:
                db.delete(cert)
                cert_deleted_count += 1

        # Also try matching via details.successful[0].id if file_path doesn't match
        if cert_deleted_count == 0 and log.details:
            try:
                successful = log.details.get("successful", [])
                if successful:
                    cert_id = successful[0].get("id")
                    if cert_id:
                        cert = (
                            db.query(models.Certificate)
                            .filter(models.Certificate.CertificateID == cert_id)
                            .first()
                        )
                        if cert:
                            db.delete(cert)
                            cert_deleted_count += 1
            except Exception:
                pass

        db.commit()
        deleted_cert = cert_deleted_count > 0

    # Delete the physical PDF file from disk
    if log.file_path and os.path.exists(log.file_path):
        try:
            os.remove(log.file_path)
            deleted_file = True
            # Remove the date folder if now empty
            parent_dir = os.path.dirname(log.file_path)
            if os.path.isdir(parent_dir) and not os.listdir(parent_dir):
                os.rmdir(parent_dir)
        except OSError as e:
            print(f"Warning: Could not delete file {log.file_path}: {e}")

    # Delete the log entry itself
    db.delete(log)
    db.commit()

    return {
        "message": "Upload log deleted successfully",
        "log_id": log_id,
        "file_deleted": deleted_file,
        "certificate_record_deleted": deleted_cert,
    }


@router.get("/", response_model=PaginatedResponse[CertificateRead])
def list_certificates(
    page: int = 1,
    size: int = 10,
    feedstock: Optional[str] = None,
    pathway: Optional[str] = None,
    origin: Optional[str] = None,
    issuing_body: Optional[str] = None,
    issue_date_start: Optional[date] = None,
    issue_date_end: Optional[date] = None,
    db: Session = Depends(get_db),
) -> PaginatedResponse[CertificateRead]:
    """List all PoS/PoC certificate records with pagination and filtering."""
    query = db.query(models.Certificate)

    if feedstock:
        query = query.filter(models.Certificate.Feedstock.ilike(f"%{feedstock}%"))
    if pathway:
        query = query.filter(models.Certificate.Pathway.ilike(f"%{pathway}%"))
    if origin:
        query = query.filter(models.Certificate.CountryOfOrigin.ilike(f"%{origin}%"))
    if issuing_body:
        query = query.filter(models.Certificate.IssuingBody.ilike(f"%{issuing_body}%"))
    if issue_date_start:
        query = query.filter(models.Certificate.IssueDate >= issue_date_start)
    if issue_date_end:
        query = query.filter(models.Certificate.IssueDate <= issue_date_end)

    total = query.count()
    certs = query.offset((page - 1) * size).limit(size).all()
    return PaginatedResponse(items=certs, total=total, page=page, size=size)


@router.post("/", response_model=CertificateRead, status_code=201)
def create_certificate(
    payload: CertificateCreate,
    db: Session = Depends(get_db),
) -> CertificateRead:
    """Create a certificate record (parsed from PoS/PoC PDF in later iterations)."""
    cert = models.Certificate(**payload.model_dump())
    db.add(cert)
    db.commit()
    db.refresh(cert)
    return cert


@router.put("/{certificate_id}", response_model=CertificateRead)
def update_certificate(
    certificate_id: str,
    payload: CertificateCreate,
    db: Session = Depends(get_db),
) -> CertificateRead:
    """Update mutable certificate fields. CertificateID itself is immutable."""
    cert: models.Certificate | None = (
        db.query(models.Certificate)
        .filter(models.Certificate.CertificateID == certificate_id)
        .first()
    )
    if not cert:
        raise HTTPException(status_code=404, detail="Certificate not found")

    data = payload.model_dump()
    data.pop("CertificateID", None)

    for key, value in data.items():
        setattr(cert, key, value)

    db.commit()
    db.refresh(cert)
    return cert


@router.delete("/{certificate_id}", status_code=204)
def delete_certificate(
    certificate_id: str,
    db: Session = Depends(get_db),
) -> None:
    """Permanently delete a certificate record."""
    cert: models.Certificate | None = (
        db.query(models.Certificate)
        .filter(models.Certificate.CertificateID == certificate_id)
        .first()
    )
    if not cert:
        raise HTTPException(status_code=404, detail="Certificate not found")
    db.delete(cert)
    db.commit()
