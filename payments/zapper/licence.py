"""Licence keys are derived, never stored in plain text.

ShapeKeeper's existing Convex purchase ledger already follows the rule
"store only SHA-256 of the licence key". We keep it: the key is regenerated
from the order id and a server-side secret, and only its hash is persisted.
Keep byte-for-byte identical semantics with convex/derive.ts and api/lib/derive.mjs.
"""

import hashlib
import hmac

PREFIX = "SK"
GROUPS = 4
GROUP_SIZE = 4
KEY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # 32 chars, no 0/O/1/I


def derive_licence_key(secret: str, order_id: str) -> str:
    digest = hmac.new(
        secret.encode("utf-8"),
        f"sk-licence:{order_id}".encode("utf-8"),
        hashlib.sha512,
    ).digest()
    raw = "".join(KEY_ALPHABET[b % len(KEY_ALPHABET)] for b in digest[:16])
    blocks = [raw[i : i + GROUP_SIZE] for i in range(0, GROUPS * GROUP_SIZE, GROUP_SIZE)]
    return "-".join([PREFIX, *blocks])


def hash_licence(key: str) -> str:
    return hashlib.sha256(key.encode("utf-8")).hexdigest()
