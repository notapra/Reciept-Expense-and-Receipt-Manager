"""Gemini Vision helper: extract expense fields from a receipt image/PDF."""
import json
import os
import re

from google import genai
from google.genai import types

# Placeholder strings the model sometimes invents — treat as missing
_NULLISH = {
    "",
    "null",
    "none",
    "n/a",
    "na",
    "unknown",
    "unclear",
    "illegible",
    "not visible",
    "not found",
    "today",
    "?",
    "-",
    "—",
}

# JSON Schema: every extractable field is nullable — model must use null when uncertain
RECEIPT_RESPONSE_SCHEMA = {
    "type": "object",
    "properties": {
        "vendor": {
            "type": "string",
            "nullable": True,
            "description": "Merchant name if fully readable; otherwise null. Never 'Unknown'.",
        },
        "amount": {
            "type": "number",
            "nullable": True,
            "description": "Grand total USD if clearly readable; otherwise null. Never estimate.",
        },
        "date": {
            "type": "string",
            "nullable": True,
            "description": "ISO YYYY-MM-DD only if fully readable; otherwise null. Never use today.",
        },
        "notes": {
            "type": "string",
            "nullable": True,
            "description": "Short purchase description if readable; otherwise null.",
        },
        "category_name": {
            "type": "string",
            "nullable": True,
            "description": "Exact org category name if confidently matched; otherwise null.",
        },
        "classification": {
            "type": "string",
            "nullable": True,
            "enum": ["personal", "business"],
            "description": (
                "personal or business only if clearly indicated on the receipt; "
                "otherwise null (do not default to business)."
            ),
        },
        "confidence": {
            "type": "string",
            "enum": ["high", "medium", "low"],
            "description": "Overall receipt readability.",
        },
    },
    "required": [
        "vendor",
        "amount",
        "date",
        "notes",
        "category_name",
        "classification",
        "confidence",
    ],
}


EXTRACT_PROMPT = """You are reading a business receipt or invoice image for a bookkeeping form.

Extract fields. Your JSON must follow the response schema. Use null for any field you are not sure about.

Org categories (category_name must be exactly one of these, or null): {categories}

CRITICAL — blank on uncertainty (do NOT guess):
- If a field is missing, cut off, blurry, partially obscured, ambiguous, or illegible → return null for THAT field.
- Never invent values. Never use placeholders like "Unknown", "N/A", "None", or today's date.
- Prefer null over a low-confidence guess. Truncated text you cannot complete confidently → null.
- amount: clear grand total / amount due in USD as a number only; unclear or conflicting totals → null.
- date: full calendar date as YYYY-MM-DD only; incomplete/ambiguous → null. Do NOT fill with today's date.
- vendor: fully readable merchant name only; truncated → null.
- notes: only if items/description are clearly readable; otherwise null.
- category_name: only an exact match from the org category list when confident; otherwise null.
- classification: "personal" or "business" ONLY if the receipt clearly indicates that; otherwise null.
  Do not assume business by default.
- confidence: high|medium|low for overall readability. Still return nulls for unclear fields — do not fail.
"""


def extract_receipt_fields(file_bytes: bytes, mime_type: str, category_names: list[str]) -> dict:
    """Call Gemini Vision and return a normalized dict of expense fields."""
    api_key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY is not configured")

    model = os.environ.get("GEMINI_MODEL", "gemini-3.8-flash")
    cats = ", ".join(category_names) if category_names else "(none provided)"
    prompt = EXTRACT_PROMPT.format(categories=cats)

    client = genai.Client(api_key=api_key)
    image_part = types.Part.from_bytes(data=file_bytes, mime_type=mime_type)
    response = client.models.generate_content(
        model=model,
        contents=[prompt, image_part],
        config=types.GenerateContentConfig(
            temperature=0.0,
            response_mime_type="application/json",
            response_json_schema=RECEIPT_RESPONSE_SCHEMA,
        ),
    )

    text = (response.text or "").strip()
    data = _parse_json(text)
    return _normalize(data, category_names)


def _parse_json(text: str) -> dict:
    """Parse model output; tolerate accidental markdown fences."""
    if not text:
        return {}
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", text, re.DOTALL)
        if match:
            return json.loads(match.group(0))
        raise ValueError("Model did not return valid JSON")


def _null_str(value):
    """Return stripped string or None if missing / placeholder / illegible marker."""
    if value is None:
        return None
    if isinstance(value, bool):
        return None
    s = str(value).strip()
    if not s or s.lower() in _NULLISH:
        return None
    return s


def _normalize(data: dict, category_names: list[str]) -> dict:
    """Sanitize fields; unclear values become null (frontend leaves inputs blank)."""
    if not isinstance(data, dict):
        data = {}

    vendor = _null_str(data.get("vendor"))
    if vendor:
        vendor = vendor[:200]

    notes = _null_str(data.get("notes"))
    if notes:
        notes = notes[:500]

    date_str = _null_str(data.get("date"))
    if date_str:
        date_str = date_str[:10]
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", date_str):
            date_str = None

    amount_cents = None
    amount = data.get("amount")
    if amount is not None and _null_str(amount) is not None:
        try:
            dollars = float(amount)
            if dollars > 0:
                amount_cents = int(round(dollars * 100))
        except (TypeError, ValueError):
            amount_cents = None

    category_name = _null_str(data.get("category_name"))
    if category_name:
        match = next(
            (c for c in category_names if c.lower() == category_name.lower()),
            None,
        )
        category_name = match
    else:
        category_name = None

    # classification: personal | business | null (also accept legacy is_personal)
    classification = _null_str(data.get("classification"))
    if classification:
        classification = classification.lower()
        if classification not in ("personal", "business"):
            classification = None

    if classification is None and "is_personal" in data:
        ip = data.get("is_personal")
        if isinstance(ip, bool):
            classification = "personal" if ip else "business"
        elif isinstance(ip, str) and ip.strip().lower() in ("true", "false"):
            classification = "personal" if ip.strip().lower() == "true" else "business"

    is_personal = None
    if classification == "personal":
        is_personal = True
    elif classification == "business":
        is_personal = False

    confidence = _null_str(data.get("confidence")) or "low"
    confidence = confidence.lower()
    if confidence not in ("high", "medium", "low"):
        confidence = "low"

    return {
        "vendor": vendor,
        "amount_cents": amount_cents,
        "amount": (amount_cents / 100.0) if amount_cents is not None else None,
        "date": date_str,
        "notes": notes,
        "category_name": category_name,
        "classification": classification,
        "is_personal": is_personal,
        "confidence": confidence,
    }
