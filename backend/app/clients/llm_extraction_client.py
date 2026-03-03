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
from typing import Optional

import pdfplumber

from app.core.config import Settings
from app.utils.json_parser import parse_llm_json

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

OUTPUT SCHEMA (column order)
Return results as a single JSON object with the following 55 keys:
1. PoS Number  2. Date of Issuance  3. Contract Number
4. Supplier Name  5. Supplier Address  6. Supplier Certification System
7. Certificate Number  8. Recipient Name  9. Recipient Address
10. Dispatch Point Address  11. Receiving Point Address  12. Date of Dispatch
13. Product Type  14. Raw Material Type  15. Additional Information
16. Country of Raw Material Origin  17. Country of Biofuel Production
18. Start date of biofuel use
19. Certified Quantity (mt)  20. Certified Quantity (m3)  21. Energy Content (MJ)
22. Total GHG Emissions (gCO2eq/MJ)
23. EU RED Compliant  24. ISCC Compliant  25. Chain of Custody
26. Comply with Art 29/RED3  27. Cultivated as intermediate Crop
28. Low ILUC Risk  29. Meets definition of waste  30. Permit number waste
31. Support for production  32. Support Scheme  33. Default RED 3 applied
34. Eec  35. El  36. Ep  37. Etd  38. Eu  39. Esca  40. Eccs  41. Eccr  42. E Unit
43. ESCA Savings  44. NUTS2 Area
45. Allocated to heat (gCO2eq/MJ heat)  46. Allocated to electricity (gCO2eq/MJ electricity)
47. Transport  48. Electricity Production  49. Electricity Outermost
50. Heating and Cooling  51. Coal Substitution
52. FSS  53. EUDR  54. Non-GMO Food  55. Non-GMO Technical

RETURN FORMAT
IMPORTANT: Output ONLY a single raw JSON object — no prose, no explanation, no markdown
fences (no ```json, no ```). The very first character of your response must be { and the
very last character must be }. Return all 55 keys even if the value is empty string."""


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
        return result

    # ------------------------------------------------------------------
    # Private: Gemini
    # ------------------------------------------------------------------

    def _extract_via_gemini(self, file_path: str) -> dict:
        """Upload the PDF to Gemini Files API and run extraction."""
        from google import genai  # type: ignore
        from google.genai import types  # type: ignore

        api_key = self._settings.GEMINI_API_KEY
        if not api_key:
            raise ValueError("GEMINI_API_KEY is required when LLM_PROVIDER='gemini'.")

        client = genai.Client(api_key=api_key)
        logger.info("[LLMClient] Uploading %s to Gemini…", file_path)

        uploaded = client.files.upload(
            file=file_path,
            config={"display_name": os.path.basename(file_path)},
        )
        try:
            logger.info("[LLMClient] Generating with %s…", self._settings.GEMINI_MODEL)
            response = client.models.generate_content(
                model=self._settings.GEMINI_MODEL,
                contents=[uploaded, EXTRACTION_PROMPT],
                config=types.GenerateContentConfig(temperature=0.0),
            )
            raw = response.text.strip()
            logger.debug("[LLMClient] Gemini raw output (first 400):\n%s", raw[:400])
            result = parse_llm_json(raw)
            result["_model_used"] = self._settings.GEMINI_MODEL
        finally:
            try:
                client.files.delete(name=uploaded.name)
            except Exception as cleanup_err:  # noqa: BLE001
                logger.warning(
                    "[LLMClient] Could not delete Gemini file: %s", cleanup_err
                )

        return result

    # ------------------------------------------------------------------
    # Private: Ollama — vision-first cascade with text LLM fallback
    # ------------------------------------------------------------------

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

            images = convert_from_path(file_path, dpi=200, first_page=1, last_page=2)
            logger.info("[LLMClient] pdf2image rendered %d page(s).", len(images))
            return images
        except Exception as err:  # noqa: BLE001
            logger.warning("[LLMClient] pdf2image failed (%s); trying pdfplumber.", err)

        # pdfplumber fallback renderer
        images = []
        with pdfplumber.open(file_path) as pdf:
            for page in pdf.pages[:2]:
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
            f"{pdf_text[:4000]}\n"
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
                if vision_errors:
                    result["_vision_fallback_reasons"] = vision_errors
                logger.info("[LLMClient] ✅ Text LLM extraction OK with %s", model_name)
                return result
            except Exception as err:  # noqa: BLE001
                logger.warning(
                    "[LLMClient] ❌ Text model %s failed: %s", model_name, err
                )

        return None

    def _extract_pdf_text(self, file_path: str, max_pages: int = 3) -> str:
        """Extract plain text from a PDF via pdfplumber."""
        text = ""
        with pdfplumber.open(file_path) as pdf:
            for page in pdf.pages[:max_pages]:
                page_text = page.extract_text()
                if page_text:
                    text += page_text + "\n"
        return text
