"""
app/utils/json_parser.py
------------------------
Robust LLM JSON response parser.

Local LLMs (e.g. minicpm-v, qwen2.5) occasionally return near-valid JSON
with minor syntactic defects — e.g. a truncated string, a trailing comma,
or a missing closing brace. This module implements a multi-stage healing
pipeline so that partial output is salvaged rather than discarded.

Single Responsibility: parsing/repairing JSON strings from LLM output.
"""

from __future__ import annotations

import json
import logging
import re

logger = logging.getLogger(__name__)

# ── Constants ─────────────────────────────────────────────────────────────────
# Matches ```json ... ``` or ``` ... ``` blocks anywhere in the response
_FENCE_BLOCK = re.compile(r"```(?:json)?\s*([\s\S]+?)```", re.IGNORECASE)
# Fallback: extract the outermost {...} block
_JSON_BLOCK = re.compile(r"\{[\s\S]+\}")


def parse_llm_json(raw_response: str) -> dict:
    """
    Parse a JSON object from a raw LLM text response.

    Strategy (applied in order):
      1. Strip markdown code fences (```json ... ```).
      2. Isolate the first ``{...}`` block; if none found, attempt to wrap
         bare ``key: value`` pairs.
      3. Try strict ``json.loads``.
      4. If that fails, apply three incremental repair heuristics and retry.
      5. Re-raise the original ``JSONDecodeError`` if all repairs fail so
         the caller can decide the fallback strategy.

    Parameters
    ----------
    raw_response:
        Raw string returned by the LLM.

    Returns
    -------
    dict
        Parsed JSON as a Python dictionary.

    Raises
    ------
    json.JSONDecodeError
        When unable to parse even after all repair attempts.
    """
    cleaned = raw_response.strip()

    # Step 1 – extract content from markdown fences (anywhere in the response)
    # Models like minicpm-v may prepend a sentence before the ``` block.
    fence_match = _FENCE_BLOCK.search(cleaned)
    if fence_match:
        cleaned = fence_match.group(1).strip()

    # Step 2 – isolate the outermost JSON block
    # Try complete {…} first; fall back to partial {… (truncated output)
    match = _JSON_BLOCK.search(cleaned)
    if match:
        cleaned = match.group(0)
    else:
        partial = re.search(r"\{[\s\S]+", cleaned)
        if partial:
            # Truncated JSON — keep everything from { and let repair stages fix it
            cleaned = partial.group(0)
        elif ":" in cleaned:
            # Bare key:value output — wrap in braces and try
            cleaned = "{" + cleaned + "}"
        else:
            logger.warning(
                "LLM response contains no JSON structure; returning empty dict."
            )
            return {}

    # Step 3 – strict parse
    original_err: json.JSONDecodeError | None = None
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError as exc:
        original_err = exc
        logger.warning(
            "Strict JSON parse failed (%s); attempting auto-repair.", original_err
        )

    # ── Repair stage 1: fix odd quote count & trailing commas ─────────────────
    repaired = cleaned
    if repaired.count('"') % 2 != 0:
        repaired += '"'
    repaired = re.sub(r",\s*}", "}", repaired)  # trailing comma before }
    repaired = re.sub(r",\s*$", "", repaired)  # trailing comma at end
    if not repaired.rstrip().endswith("}"):
        repaired += "\n}"

    try:
        return json.loads(repaired)
    except json.JSONDecodeError:
        pass

    # ── Repair stage 2: cap broken last line ──────────────────────────────────
    lines = repaired.split("\n")
    if len(lines) > 1:
        # Find the last non-closing-brace line to fix
        idx = -2 if lines[-1].strip() == "}" else -1
        last = lines[idx]
        if '"' in last and not last.strip().endswith('"'):
            if last.strip().endswith(","):
                last = last.rstrip(",") + '",'
            else:
                last += '"'
        lines[idx] = last
        try:
            return json.loads("\n".join(lines))
        except json.JSONDecodeError:
            pass

    # ── Repair stage 3: truncated output — close open string + brace ──────────
    # Handles cases like: {"key": "value truncated here
    truncated = cleaned.rstrip()
    if not truncated.endswith("}"):
        # Count unmatched quotes — if odd, close the string first
        if truncated.count('"') % 2 != 0:
            truncated += '"'
        # Remove any trailing comma before closing
        truncated = re.sub(r",\s*$", "", truncated)
        truncated += "\n}"
        try:
            return json.loads(truncated)
        except json.JSONDecodeError:
            pass

    # ── Repair stage 4: nothing worked — escalate ─────────────────────────────
    logger.error("All JSON repair attempts failed. Original error: %s", original_err)
    raise original_err
