"""
app/clients/llm_extraction_client.py
-------------------------------------
Unified LLM client for ISCC PoS PDF data extraction.

This module abstracts the two supported LLM backends:
  - **Gemini API** (cloud): google-genai SDK
  - **Ollama** (local): multi-stage vision → text pipeline

The ``LLMExtractionClient`` class follows the Open/Closed Principle —
adding a new provider (e.g. OpenAI) requires only adding a new method and
updating ``extract()``, without modifying existing logic.

All JSON parsing is delegated to ``app.utils.json_parser`` (Single
Responsibility) and all config is injected via ``app.core.config``.
"""

from __future__ import annotations

import base64
import io
import logging
import os
import time
from typing import Optional

import pdfplumber

from app.core.config import Settings
from app.utils.json_parser import parse_llm_json

# Retry configuration for transient 503 / UNAVAILABLE errors
_GEMINI_RETRY_ATTEMPTS = 3
_GEMINI_RETRY_DELAYS = [5, 15, 30]  # seconds between each attempt
_FALLBACK_MODEL = "gemini-2.5-flash-lite"  # lighter model used if primary keeps 503-ing

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Extraction prompt (the 55-field ISCC PoS schema description)
# ---------------------------------------------------------------------------
EXTRACTION_PROMPT = """\
ROLE
You are an expert data extractor for ISCC EU / RED III Proof of Sustainability (PoS) documents.
Your job: produce an accurate, audit-ready structured output for Excel — no guessing.

INPUT
You will receive an ISCC EU PoS PDF (v4.0+; RED III). The PDF may contain
checkboxes, free text, numbers, dates, and percentage values with comma decimals.

CRITICAL RULES
1) Source-of-truth: Only extract what is explicitly present in the PoS. Do NOT guess or infer.
2) "N/A": If the document explicitly shows N/A, return the string "N/A".
3) Empty: If a field exists but is not filled and has no Yes/No checkbox context, return an empty string "".
4) Dates: Preserve the date format exactly as printed (e.g., 24/02/2026).
5) Address substitution:
   - If the Dispatch Address has a "same as supplier" checkbox ticked → set Dispatch Point Address = Supplier Address.
   - If the Receiving Address has a "same as recipient" checkbox ticked → set Receiving Point Address = Recipient Address.
6) Quantity & Unit handling (SAF):
   - Determine the certified quantity unit from the unit tick box next to the value (mt, m³, metric tons) OR the unit printed next to the number if boxes are unticked.
   - Conversion rule for Sustainable Aviation Fuel: 1 metric ton = 1.25 m³ (exact).
   - Always output BOTH: "Certified Quantity (mt)" and "Certified Quantity (m3)".
     - If the PoS quantity is in mt, copy mt and compute m3 = mt * 1.25.
     - If the PoS quantity is in m³, copy m3 and compute mt = m3 / 1.25.
7) GHG components and savings:
   - Eec, El, Ep, Etd, Eu, Esca, Eccs, Eccr, and total E (with unit string).
   - "Allocated to heat (gCO2eq/MJ heat)" and "Allocated to electricity (gCO2eq/MJ electricity)" are small numeric allocation values. Do NOT confuse these with percentage savings.
8) Checkbox logic (Yes/No fields):
   - If "Yes" is ticked → return "Yes". If "No" is ticked → return "No". If neither → return "".
9) Percent formatting: Return comma-decimal percentages as printed, e.g., 74,5 (not 74.5, no %).
10) Output integrity checks: Validate each field before returning (see rules 7-9).
11) Derived country fields — IMPORTANT — normalise to official ISO country name:
   - "Supplier Country": Extract the country from the Supplier Address. Return ONLY the official country name.
     Normalisation rules: "Great Britain" → "United Kingdom", "Holland" → "Netherlands", "USA" → "United States", etc.
   - "Recipient Country": Same logic from the Recipient Address.
   - NEVER return "Great Britain" — always use "United Kingdom" for any UK territory.
   - NEVER return "Holland" — always use "Netherlands".
   - NEVER return "United States of America" — always use "United States".

13) Certification System Inference (MANDATORY):
   - The "Supplier Certification System" is critical for compliance.
   - If the text "ISCC PLUS" or "ISCC+" appears ANYWHERE in the document (header, footer, logos, or body text), you MUST return "ISCC PLUS" for this field. This takes precedence over any other certification system found.
   - Other common systems: "ISCC EU", "REDcert-EU", "SURE", "KBS", "Better Biomass".
   - If no system is explicitly labeled, infer it from the document context/logos.
   - If still unknown, return "".

12) Others (catchall):
   - Review the entire document for any value, label, or data point that does NOT clearly map to one of the 55 listed fields.
   - If you find any such information (e.g., additional certification codes, energy labels, references, custom fields), capture them as "field: value" pairs separated by commas in the "Others" field.
   - If nothing is missing, return an empty string for "Others".

OUTPUT SCHEMA (keys ONLY)
Return results as a single JSON object with these EXACT keys (no numbers):
- PoS Number, Date of Issuance, Contract Number, Supplier Name, Supplier Address, Supplier Country, Supplier Certification System
- Certificate Number, Recipient Name, Recipient Address, Recipient Country, Dispatch Point Address, Receiving Point Address, Date of Dispatch
- Product Type, Raw Material Type, Additional Information, Country of Raw Material Origin, Country of Biofuel Production, Start date of biofuel use
- Certified Quantity (mt), Certified Quantity (m3), Energy Content (MJ), Total GHG Emissions (gCO2eq/MJ), EU RED Compliant, ISCC Compliant
- Chain of Custody, Comply with Art 29/RED3, Cultivated as intermediate Crop, Low ILUC Risk, Meets definition of waste, Permit number waste
- Support for production, Support Scheme, Default RED 3 applied, Eec, El, Ep, Etd, Eu, Esca, Eccs, Eccr, E Unit, ESCA Savings, NUTS2 Area
- Allocated to heat (gCO2eq/MJ heat), Allocated to electricity (gCO2eq/MJ electricity), Transport, Electricity Production, Electricity Outermost
- Heating and Cooling, Coal Substitution, FSS, EUDR, Non-GMO Food, Non-GMO Technical, Others

RETURN FORMAT
IMPORTANT: Output ONLY a single raw JSON object — no prose, no explanation, no markdown
fences (no ```json, no ```). The very first character of your response must be { and the
very last character must be }. Return all 58 keys even if the value is empty string."""

SYSTEM_SCAN_PROMPT = """\
ROLE: Expert Certification Auditor.
TASK: Identify the "Supplier Certification System" from the attached document.
COMMON SYSTEMS: ISCC EU, ISCC PLUS, REDcert-EU, SURE, KBS, Better Biomass.
RULES:
1. Scan all pages, headers, footers, and logos.
2. EXCEPTIONALLY CRITICAL: If "ISCC PLUS" or "ISCC+" is found, you MUST return "ISCC PLUS" regardless of any other fields.
3. Return ONLY a JSON object: {"Supplier Certification System": "ISCC PLUS"}.
4. If unknown, return {"Supplier Certification System": ""}.
"""


class LLMExtractionClient:
    """
    Facade for LLM-based PDF data extraction.

    Supports two providers selectable via ``settings.LLM_PROVIDER``:

    - ``"gemini"``  → calls Google Gemini API (cloud, requires GEMINI_API_KEY).
    - ``"ollama"``  → runs local Ollama models in a vision-first/text-fallback
                        cascade.

    Parameters
    ----------
    settings:
        Injected ``Settings`` instance (allows mocking in tests).
    """

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    # ------------------------------------------------------------------
    # Public interface
    # ------------------------------------------------------------------

    def extract(self, file_path: str) -> dict:
        """
        Extract structured PoS data from a PDF file.

        Delegates to the provider indicated by ``LLM_PROVIDER`` setting.

        Parameters
        ----------
        file_path:
            Absolute path to the PDF on disk.

        Returns
        -------
        dict
            55-field extraction result plus internal metadata keys
            (``_model_used``, ``_extraction_method``,
            ``_vision_fallback_reasons`` when applicable).

        Raises
        ------
        RuntimeError
            When all extraction attempts (vision + text) fail.
        ValueError
            When a required configuration value is missing (e.g. API key).
        """
        provider = self._settings.LLM_PROVIDER.lower()
        logger.info("[LLMClient] Provider: %s | File: %s", provider, file_path)

        # ── Stage 1: Quick Scan (Certification System) ────────────────────────
        system_result = {}
        try:
            if provider == "gemini":
                system_result = self._quick_scan_gemini(file_path)
            else:
                system_result = self._quick_scan_ollama(file_path)
            
            scanned_system = system_result.get("Supplier Certification System")
            if scanned_system:
                logger.info("[LLMClient] Quick Scan found system: %s", scanned_system)
            else:
                logger.info("[LLMClient] Quick Scan found no system.")
        except Exception as scan_err:
            logger.warning("[LLMClient] Quick Scan failed: %s", scan_err)

        # ── Stage 2: Full Extraction ──────────────────────────────────────────
        if provider == "gemini":
            result = self._extract_via_gemini(file_path)
            result["_extraction_method"] = "gemini_api"
        else:
            result = self._extract_via_ollama(file_path)
            model_used = result.get("_model_used", "")
            is_vision = "vl" in model_used.lower() or "-v" in model_used.lower()
            result["_extraction_method"] = (
                "ollama_vision" if is_vision else "ollama_text"
            )

        # ── Stage 3: Merge Quick Scan Result if Full Extraction missed it ─────
        scanned_system = system_result.get("Supplier Certification System")
        if scanned_system and not result.get("Supplier Certification System"):
            logger.info("[LLMClient] Merging Quick Scan system into full result.")
            result["Supplier Certification System"] = scanned_system

        # ── Stage 4: Always provide raw text for backend failsafe ─────────────
        if "_raw_text" not in result:
            result["_raw_text"] = self._extract_pdf_text(file_path, max_pages=6)

        return result

    # ------------------------------------------------------------------
    # Private: Gemini
    # ------------------------------------------------------------------

    def _quick_scan_gemini(self, file_path: str) -> dict:
        """Single-field scan for Certification System via Gemini (PDF -> Vision Fallback)."""
        try:
            from google import genai
            from google.genai import types
            api_key = self._settings.GEMINI_API_KEY
            if not api_key:
                return {}
            
            client = genai.Client(api_key=api_key)
            
            # 1. Try native PDF scan with retry on 503
            last_err = None
            for attempt in range(_GEMINI_RETRY_ATTEMPTS):
                model_to_use = self._settings.GEMINI_MODEL if attempt < 2 else _FALLBACK_MODEL
                try:
                    uploaded = client.files.upload(file=file_path)
                    try:
                        response = client.models.generate_content(
                            model=model_to_use,
                            contents=[uploaded, SYSTEM_SCAN_PROMPT]
                        )
                        result = parse_llm_json(response.text.strip())
                        if result.get("Supplier Certification System"):
                            return result
                        break  # Got a valid response, no need to retry
                    finally:
                        client.files.delete(name=uploaded.name)
                except Exception as err:
                    last_err = err
                    err_str = str(err)
                    if "503" in err_str or "UNAVAILABLE" in err_str:
                        delay = _GEMINI_RETRY_DELAYS[attempt]
                        logger.warning(
                            "[LLMClient] Quick scan 503 on attempt %d/%d with model %s — retrying in %ds…",
                            attempt + 1, _GEMINI_RETRY_ATTEMPTS, model_to_use, delay
                        )
                        time.sleep(delay)
                    else:
                        raise  # Non-503 error, don't retry

            if last_err and ("503" in str(last_err) or "UNAVAILABLE" in str(last_err)):
                logger.warning("[LLMClient] Quick scan Gemini exhausted retries: %s", last_err)
                return {}

            # 2. Try vision fallback (Gemini handles images well)
            logger.info("[LLMClient] Gemini native scan failed for system — trying vision fallback.")
            images = self._render_pdf_pages(file_path)
            if images:
                # Convert PIL images to binary for the SDK
                genai_images = []
                for img in images:
                    buf = io.BytesIO()
                    img.save(buf, format="PNG")
                    genai_images.append(types.Part.from_bytes(data=buf.getvalue(), mime_type="image/png"))

                response = client.models.generate_content(
                    model=self._settings.GEMINI_MODEL,
                    contents=[SYSTEM_SCAN_PROMPT, *genai_images]
                )
                return parse_llm_json(response.text.strip())

        except Exception as err:
            logger.warning("[LLMClient] Quick scan Gemini failed: %s", err)
            return {}
        return {}

    def _extract_via_gemini(self, file_path: str) -> dict:
        """Upload the PDF to Gemini Files API and run extraction."""
        from google import genai  # type: ignore
        from google.genai import types  # type: ignore

        api_key = self._settings.GEMINI_API_KEY
        if not api_key:
            raise ValueError("GEMINI_API_KEY is required when LLM_PROVIDER='gemini'.")

        client = genai.Client(api_key=api_key)
        logger.info("[LLMClient] Uploading %s to Gemini…", file_path)

        prompt_header = (
            "CRITICAL: If the document contains 'ISCC PLUS' or 'ISCC+', "
            "the 'Supplier Certification System' field MUST be 'ISCC PLUS'.\n\n"
        )

        last_err = None
        for attempt in range(_GEMINI_RETRY_ATTEMPTS):
            model_to_use = self._settings.GEMINI_MODEL if attempt < 2 else _FALLBACK_MODEL
            logger.info(
                "[LLMClient] Extraction attempt %d/%d with model %s…",
                attempt + 1, _GEMINI_RETRY_ATTEMPTS, model_to_use
            )
            uploaded = client.files.upload(
                file=file_path,
                config={"display_name": os.path.basename(file_path)},
            )
            try:
                response = client.models.generate_content(
                    model=model_to_use,
                    contents=[uploaded, prompt_header + EXTRACTION_PROMPT],
                    config=types.GenerateContentConfig(temperature=0.0),
                )
                raw = response.text.strip()
                logger.debug("[LLMClient] Gemini raw output (first 400):\n%s", raw[:400])
                result = parse_llm_json(raw)
                result["_model_used"] = model_to_use
                result["_raw_text"] = self._extract_pdf_text(file_path, max_pages=6)
                return result  # Success — exit retry loop
            except Exception as err:
                last_err = err
                err_str = str(err)
                try:
                    client.files.delete(name=uploaded.name)
                except Exception:  # noqa: BLE001
                    pass
                if "503" in err_str or "UNAVAILABLE" in err_str:
                    delay = _GEMINI_RETRY_DELAYS[attempt]
                    logger.warning(
                        "[LLMClient] Extraction 503 on attempt %d/%d with %s — retrying in %ds…",
                        attempt + 1, _GEMINI_RETRY_ATTEMPTS, model_to_use, delay
                    )
                    if attempt < _GEMINI_RETRY_ATTEMPTS - 1:
                        time.sleep(delay)
                else:
                    raise  # Non-503, propagate immediately
            else:
                try:
                    client.files.delete(name=uploaded.name)
                except Exception as cleanup_err:  # noqa: BLE001
                    logger.warning("[LLMClient] Could not delete Gemini file: %s", cleanup_err)

        # All retries exhausted
        raise RuntimeError(f"Gemini extraction failed after {_GEMINI_RETRY_ATTEMPTS} attempts: {last_err}")

    # ------------------------------------------------------------------
    # Private: Ollama — vision-first cascade with text LLM fallback
    # ------------------------------------------------------------------

    def _quick_scan_ollama(self, file_path: str) -> dict:
        """Single-field scan for Certification System via Ollama (Vision -> Text)."""
        import ollama
        images = self._render_pdf_pages(file_path)
        if images:
            b64_list = self._images_to_b64(images)
            for model_name in self._settings.OLLAMA_VISION_MODELS:
                try:
                    resp = ollama.chat(
                        model=model_name,
                        messages=[{"role": "user", "content": SYSTEM_SCAN_PROMPT, "images": b64_list}]
                    )
                    return parse_llm_json(resp["message"]["content"].strip())
                except Exception:
                    continue
        
        # Text fallback for quick scan
        try:
            text = self._extract_pdf_text(file_path)[:12000]
            for model_name in self._settings.OLLAMA_TEXT_MODELS:
                resp = ollama.chat(
                    model=model_name,
                    messages=[{"role": "user", "content": f"{SYSTEM_SCAN_PROMPT}\nTEXT:\n{text}"}]
                )
                return parse_llm_json(resp["message"]["content"].strip())
        except Exception:
            pass
        
        return {}

    def _extract_via_ollama(self, file_path: str) -> dict:
        """
        3-stage local extraction pipeline:

        Stage 1 — Vision  : Renders PDF pages as PNG images → sends to vision
                            models in order until one succeeds.
        Stage 2 — Text    : If all vision models fail, extracts PDF text with
                            pdfplumber and sends to text models.
        """
        import ollama  # type: ignore

        vision_errors: list[str] = []

        # ── Stage 1: Vision LLM ───────────────────────────────────────
        images = self._render_pdf_pages(file_path)
        if images:
            result = self._try_vision_models(images, vision_errors, ollama)
            if result is not None:
                return result
        else:
            logger.warning("[LLMClient] No pages rendered — skipping vision stage.")
            vision_errors.append("No page images rendered")

        # ── Stage 2: Text LLM fallback ────────────────────────────────
        logger.info(
            "[LLMClient] All vision models exhausted — falling back to text LLM."
        )
        result = self._try_text_models(file_path, vision_errors, ollama)
        if result is not None:
            return result

        raise RuntimeError(
            "All LLM stages failed. See _vision_fallback_reasons for details."
        )

    def _render_pdf_pages(self, file_path: str) -> list:
        """Render first 2 pages of a PDF to PIL Images."""
        try:
            from pdf2image import convert_from_path  # type: ignore

            images = convert_from_path(file_path, dpi=200, first_page=1, last_page=4)
            logger.info("[LLMClient] pdf2image rendered %d page(s).", len(images))
            return images
        except Exception as err:  # noqa: BLE001
            logger.warning("[LLMClient] pdf2image failed (%s); trying pdfplumber.", err)

        # pdfplumber fallback renderer
        images = []
        with pdfplumber.open(file_path) as pdf:
            for page in pdf.pages[:4]:
                images.append(page.to_image(resolution=200).original)
        return images

    def _images_to_b64(self, images: list) -> list[str]:
        """Convert PIL Images to base64-encoded PNG strings."""
        result = []
        for img in images:
            buf = io.BytesIO()
            img.save(buf, format="PNG")
            result.append(base64.b64encode(buf.getvalue()).decode("utf-8"))
        return result

    def _try_vision_models(
        self,
        images: list,
        vision_errors: list[str],
        ollama_module: object,
    ) -> Optional[dict]:
        """Iterate vision models; return first successful extraction or None."""
        image_b64_list = self._images_to_b64(images)

        for model_name in self._settings.OLLAMA_VISION_MODELS:
            try:
                logger.info("[LLMClient] Vision stage — trying: %s", model_name)
                response = ollama_module.chat(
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
                logger.debug(
                    "[LLMClient] Vision raw output (%s):\n%s", model_name, raw[:400]
                )
                result = parse_llm_json(raw)
                result["_model_used"] = model_name
                logger.info("[LLMClient] ✅ Vision extraction OK with %s", model_name)
                return result
            except Exception as err:  # noqa: BLE001
                logger.warning(
                    "[LLMClient] ❌ Vision model %s failed: %s", model_name, err
                )
                vision_errors.append(f"{model_name}: {err}")

        return None

    def _try_text_models(
        self,
        file_path: str,
        vision_errors: list[str],
        ollama_module: object,
    ) -> Optional[dict]:
        """Extract PDF text then iterate text models; return first success or None."""
        pdf_text = self._extract_pdf_text(file_path)
        if not pdf_text.strip():
            raise ValueError("No text could be extracted from the PDF for text LLM.")

        logger.info("[LLMClient] Extracted %d chars for text LLM.", len(pdf_text))

        user_prompt = (
            f"{EXTRACTION_PROMPT}\n\n"
            "Here is the text extracted from the certificate document:\n"
            "---\n"
            f"{pdf_text[:12000]}\n"
            "---\n"
            "IMPORTANT: Output ONLY raw JSON. First char must be {, last char must be }."
            " No markdown, no explanation."
        )

        for model_name in self._settings.OLLAMA_TEXT_MODELS:
            try:
                logger.info("[LLMClient] Text LLM stage — trying: %s", model_name)
                response = ollama_module.chat(
                    model=model_name,
                    messages=[{"role": "user", "content": user_prompt}],
                    options={"temperature": 0.0},
                )
                raw = response["message"]["content"].strip()
                logger.debug(
                    "[LLMClient] Text raw output (%s):\n%s", model_name, raw[:400]
                )
                result = parse_llm_json(raw)
                result["_model_used"] = f"{model_name} (text-fallback)"
                result["_raw_text"] = pdf_text
                if vision_errors:
                    result["_vision_fallback_reasons"] = vision_errors
                logger.info("[LLMClient] ✅ Text LLM extraction OK with %s", model_name)
                return result
            except Exception as err:  # noqa: BLE001
                logger.warning(
                    "[LLMClient] ❌ Text model %s failed: %s", model_name, err
                )

        return None

    def _extract_pdf_text(self, file_path: str, max_pages: int = 6) -> str:
        """Extract plain text from a PDF via pdfplumber."""
        text = ""
        with pdfplumber.open(file_path) as pdf:
            for page in pdf.pages[:max_pages]:
                page_text = page.extract_text()
                if page_text:
                    text += page_text + "\n"
        return text
