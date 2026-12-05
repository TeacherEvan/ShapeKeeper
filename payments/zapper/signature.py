"""Zapper payment notification signature validation (Hosted Payment Page V3.1).

Contract source: zapper.gitbook.io/integrations/web/hosted-payment-page
Section "Signature Validation". The signature is SHA-256 over a pipe-delimited
string built in a FIXED order, using the merchant SITE API key for V3.1.
"""

import hashlib
import hmac

# Order is part of the wire protocol. Do not sort or reorder.
SIGNATURE_FIELDS = (
    "sessionId",
    "amount",
    "currencyISOCode",
    "merchantOrderId",
    "paymentReference",
    "paymentStatus",
    "paymentUTCDate",
    "userMessage",
)


def signature_payload(api_key: str, notification: dict) -> str:
    """Build the exact string Zapper hashes.

    Missing and explicit-null values both hash as empty strings, matching the
    documented JS example's `userMessage || ""`.
    """
    values = []
    for field in SIGNATURE_FIELDS:
        value = notification.get(field)
        values.append("" if value is None else str(value))
    return "|".join([api_key, *values])


def compute_signature(api_key: str, notification: dict) -> str:
    """Return the lowercase hex SHA-256 signature Zapper should have sent."""
    return hashlib.sha256(signature_payload(api_key, notification).encode("utf-8")).hexdigest()


def signature_is_valid(api_key: str, notification: dict, signature: object) -> bool:
    """Constant-time validation; tolerate Zapper's case-insensitive comparison."""
    if not isinstance(api_key, str) or not api_key:
        return False
    if not isinstance(signature, str) or not signature:
        return False
    expected = compute_signature(api_key, notification)
    return hmac.compare_digest(expected.lower().encode("ascii"), signature.lower().encode("utf-8"))
