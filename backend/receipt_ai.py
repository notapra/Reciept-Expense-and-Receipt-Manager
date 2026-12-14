"""Gemini Vision helper: extract receipt line items for review before save."""
import io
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

# Max edge length sent to Gemini (receipts stay readable; huge phone photos get smaller/faster)
_MAX_IMAGE_EDGE = 1280
_JPEG_QUALITY = 72

# Every key listed in required; uncertain scalars use nullable=True (return null, don't omit).
RECEIPT_RESPONSE_SCHEMA = {
    "type": "object",
    "properties": {
        "vendor": {
            "type": "string",
            "nullable": True,
            "description": "Merchant name if readable; otherwise null.",
        },
        "date": {
            "type": "string",
            "nullable": True,
            "description": "ISO YYYY-MM-DD if fully readable; otherwise null.",
        },
        "tax_total": {
            "type": "number",
            "nullable": True,
            "description": "Tax total in USD if clearly shown; otherwise null.",
        },
        "receipt_total": {
            "type": "number",
            "nullable": True,
            "description": "Grand total in USD if clearly readable; otherwise null.",
        },
        "items": {
            "type": "array",
            "description": "Every purchased line item (not tax/tip/total rows).",
            "items": {
                "type": "object",
                "properties": {
                    "name": {
                        "type": "string",
                        "description": "Readable item name; expand abbreviations when clear.",
                    },
                    "price": {
                        "type": "number",
                        "nullable": True,
                        "description": "Line price in USD if readable; otherwise null.",
                    },
                    "category_name": {
                        "type": "string",
                        "nullable": True,
                        "description": "Best org category, or null if unsure.",
                    },
                    "classification": {
                        "type": "string",
                        "nullable": True,
                        "enum": ["personal", "business"],
                        "description": "personal/business if clear; else null.",
                    },
                },
                "required": ["name", "price", "category_name", "classification"],
            },
        },
        "confidence": {
            "type": "string",
            "enum": ["high", "medium", "low"],
        },
    },
    "required": [
        "vendor",
        "date",
        "tax_total",
        "receipt_total",
        "items",
        "confidence",
    ],
}


EXTRACT_PROMPT = """Extract receipt data as JSON for bookkeeping.
Org categories (use exact name or null): {categories}

Rules:
- items: every purchased line (skip tax/tip/subtotal/total). Expand abbreviations into readable names when clear.
- category_name: best matching org category when confident, else null (tax treatment differs by category).
- classification: personal|business only if clear, else null.
- vendor, date (YYYY-MM-DD), tax_total, receipt_total, item price: null if missing/illegible — never invent.
- Always include all required keys.
"""


def _prepare_image_for_gemini(file_bytes: bytes, mime_type: str) -> tuple[bytes, str]:
    """Downscale/compress images so Gemini calls are faster. PDFs passed through."""
    mime = (mime_type or "").lower()
    if "pdf" in mime:
        return file_bytes, mime_type or "application/pdf"

    try:
        from PIL import Image

        img = Image.open(io.BytesIO(file_bytes))
        if img.mode in ("RGBA", "P"):
            img = img.convert("RGB")
        elif img.mode != "RGB":
            img = img.convert("RGB")

        w, h = img.size
        longest = max(w, h)
        if longest > _MAX_IMAGE_EDGE:
            scale = _MAX_IMAGE_EDGE / float(longest)
            img = img.resize(
                (max(1, int(w * scale)), max(1, int(h * scale))),
                Image.Resampling.LANCZOS,
            )

        out = io.BytesIO()
        img.save(out, format="JPEG", quality=_JPEG_QUALITY, optimize=True)
        return out.getvalue(), "image/jpeg"
    except Exception:
        return file_bytes, mime_type


def extract_receipt_fields(file_bytes: bytes, mime_type: str, category_names: list[str]) -> dict:
    """Call Gemini Vision and return normalized receipt + line items."""
    api_key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY is not configured")

    # flash-lite is much lower latency for structured extraction than full flash
    model = os.environ.get("GEMINI_MODEL", "gemini-3.5-flash-lite")
    cats = ", ".join(category_names) if category_names else "(none provided)"
    prompt = EXTRACT_PROMPT.format(categories=cats)

    prepared_bytes, prepared_mime = _prepare_image_for_gemini(file_bytes, mime_type)

    client = genai.Client(api_key=api_key)
    image_part = types.Part.from_bytes(data=prepared_bytes, mime_type=prepared_mime)

    config_kwargs = dict(
        temperature=0.0,
        response_mime_type="application/json",
        response_json_schema=RECEIPT_RESPONSE_SCHEMA,
        max_output_tokens=2048,
    )
    # flash-lite rejects thinking_config (MINIMAL); omit it for this model
    try:
        # Lower media tokens = faster vision calls (receipts are high-contrast text)
        config_kwargs["media_resolution"] = types.MediaResolution.MEDIA_RESOLUTION_LOW
    except Exception:
        pass

    response = client.models.generate_content(
        model=model,
        contents=[prompt, image_part],
        config=types.GenerateContentConfig(**config_kwargs),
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


def _money(value):
    """Parse a positive USD amount to float, or None."""
    if value is None:
        return None
    if _null_str(value) is None and not isinstance(value, (int, float)):
        return None
    try:
        dollars = float(value)
        if dollars > 0:
            return round(dollars, 2)
    except (TypeError, ValueError):
        pass
    return None


def _match_category(name, category_names: list[str]):
    if not name:
        return None
    return next((c for c in category_names if c.lower() == name.lower()), None)


def _normalize_item(raw, category_names: list[str]) -> dict:
    if not isinstance(raw, dict):
        raw = {}

    name = _null_str(raw.get("name")) or "Item"
    name = name[:200]

    price = _money(raw.get("price"))

    category_name = _match_category(_null_str(raw.get("category_name")), category_names)

    classification = _null_str(raw.get("classification"))
    if classification:
        classification = classification.lower()
        if classification not in ("personal", "business"):
            classification = None

    return {
        "name": name,
        "price": price,
        "amount_cents": int(round(price * 100)) if price is not None else None,
        "category_name": category_name,
        "classification": classification,
        "is_personal": (
            True if classification == "personal"
            else False if classification == "business"
            else None
        ),
    }


def _normalize(data: dict, category_names: list[str]) -> dict:
    """Sanitize receipt + items; unclear scalars become null."""
    if not isinstance(data, dict):
        data = {}

    vendor = _null_str(data.get("vendor"))
    if vendor:
        vendor = vendor[:200]

    date_str = _null_str(data.get("date"))
    if date_str:
        date_str = date_str[:10]
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", date_str):
            date_str = None

    tax_total = _money(data.get("tax_total"))
    receipt_total = _money(data.get("receipt_total"))
    if receipt_total is None:
        receipt_total = _money(data.get("amount"))

    raw_items = data.get("items")
    if not isinstance(raw_items, list):
        raw_items = []
    items = [_normalize_item(it, category_names) for it in raw_items]

    confidence = _null_str(data.get("confidence")) or "low"
    confidence = confidence.lower()
    if confidence not in ("high", "medium", "low"):
        confidence = "low"

    return {
        "vendor": vendor,
        "date": date_str,
        "tax_total": tax_total,
        "receipt_total": receipt_total,
        "amount": receipt_total,
        "amount_cents": (
            int(round(receipt_total * 100)) if receipt_total is not None else None
        ),
        "items": items,
        "confidence": confidence,
    }
