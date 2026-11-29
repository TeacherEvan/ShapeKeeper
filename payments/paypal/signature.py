"""Thin signature verification helper.

PayPal's Own verification endpoint is the sole authority: a locally computed
HMAC is not trusted. This module only adapts the client call so the service
can depend on a small, readable interface.
"""


def verify_webhook_signature(client, headers, event):
    """Return True only when PayPal confirms the transmission signature."""
    if not isinstance(event, dict):
        return False
    try:
        return bool(client.verify_webhook(headers, event))
    except Exception:
        # A verification outage must fail closed: never issue a key on an
        # unverifiable callback. Mirror Zapper's fail-closed discipline.
        return False
