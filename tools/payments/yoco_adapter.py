"""Yoco webhook primitives for ShapeKeeper.

Scope: signature verification, replay window, exact-price authorization and
idempotency. No network calls, no account access, no secrets stored here.

Yoco reference (Checkout API): signed content is
``webhook-id.webhook-timestamp.raw_body``; the ``whsec_`` secret is base64
decoded and HMAC-SHA256 is base64 encoded; ``webhook-signature`` may hold
multiple ``v1,<signature>`` values separated by spaces.
"""
from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import time
from dataclasses import dataclass


@dataclass(frozen=True)
class VerificationResult:
    ok: bool
    reason: str = "ok"


def _header(headers, name):
    """Case-insensitive header lookup that never logs values."""
    wanted = name.lower()
    for key, value in headers.items():
        if str(key).lower() == wanted:
            return value
    return None


def verify_webhook_signature(
    headers,
    raw_body,
    secret,
    now=None,
    tolerance_seconds=180,
) -> VerificationResult:
    """Verify a Yoco webhook signature and timestamp window.

    ``raw_body`` may be str or bytes; it must be the exact unparsed request body.
    """
    event_id = _header(headers, "webhook-id")
    timestamp_raw = _header(headers, "webhook-timestamp")
    signature_header = _header(headers, "webhook-signature")
    if not event_id or not timestamp_raw or not signature_header:
        return VerificationResult(False, "missing_headers")

    try:
        timestamp = int(timestamp_raw)
    except (TypeError, ValueError):
        return VerificationResult(False, "bad_timestamp")

    current = int(time.time()) if now is None else int(now)
    if abs(current - timestamp) > tolerance_seconds:
        return VerificationResult(False, "stale_timestamp")

    if not isinstance(secret, str) or not secret.startswith("whsec_"):
        return VerificationResult(False, "bad_secret")
    try:
        secret_bytes = base64.b64decode(secret.split("_", 1)[1], validate=True)
    except (binascii.Error, ValueError):
        return VerificationResult(False, "bad_secret")
    if not secret_bytes:
        return VerificationResult(False, "bad_secret")

    try:
        body = raw_body.decode("utf-8") if isinstance(raw_body, bytes) else str(raw_body)
    except UnicodeDecodeError:
        return VerificationResult(False, "bad_body")
    signed_content = f"{event_id}.{timestamp}.{body}"
    expected = base64.b64encode(
        hmac.new(secret_bytes, signed_content.encode("utf-8"), hashlib.sha256).digest()
    ).decode("ascii")

    for part in str(signature_header).split():
        prefix, separator, supplied = part.partition(",")
        if (
            separator
            and prefix == "v1"
            and hmac.compare_digest(supplied.encode("utf-8"), expected.encode("ascii"))
        ):
            return VerificationResult(True, "ok")
    return VerificationResult(False, "bad_signature")


def authorize_payment(
    amount_cents,
    currency,
    status,
    expected_amount_cents,
    expected_currency,
    allowed_statuses=("success",),
) -> bool:
    """Fail-closed check before minting an entitlement."""
    if amount_cents != expected_amount_cents:
        return False
    if str(currency).upper() != str(expected_currency).upper():
        return False
    return str(status).lower() in {str(s).lower() for s in allowed_statuses}


def first_time_seen(event_id, seen_ids) -> bool:
    """Return True only the first time an event id is presented."""
    if event_id in seen_ids:
        return False
    seen_ids.add(event_id)
    return True
