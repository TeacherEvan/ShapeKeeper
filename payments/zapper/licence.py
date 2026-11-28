"""Licence keys are derived, never stored in plain text.

ShapeKeeper's existing Convex purchase ledger already follows the rule
"store only SHA-256 of the licence key". We keep it: the key is regenerated
from the order id and a server-side secret, and only its hash is persisted.
"""

import base64
import hashlib
import hmac

PREFIX = "SK"
GROUPS = 4
GROUP_SIZE = 4


def derive_licence_key(secret: str, order_id: str) -> str:
    digest = hmac.new(secret.encode("utf-8"), order_id.encode("utf-8"), hashlib.sha256).digest()
    raw = base64.b32encode(digest[:10]).decode("ascii").rstrip("=")
    # b32 alphabet omits 0/1/8/9, so the key is unambiguous when read aloud.
    blocks = [raw[i : i + GROUP_SIZE] for i in range(0, GROUPS * GROUP_SIZE, GROUP_SIZE)]
    return "-".join([PREFIX, *blocks])


def hash_licence(key: str) -> str:
    return hashlib.sha256(key.encode("utf-8")).hexdigest()
