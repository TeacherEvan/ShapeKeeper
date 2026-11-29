"""Read PayPal credential names from a dotenv-style file.

Security: this module returns a dict to the caller, but it never logs, prints,
or serialises a value. Callers must use `paypal_names_present` when reporting
status so only NAMES cross the wire into chat or logs.
"""

from payments.paypal.config import REQUIRED as PAYPAL_NAMES


def load_env(source):
    """Parse KEY=VALUE lines from a path or file-like object.

    Tolerates `export ` prefixes, surrounding whitespace, blank lines and
    comments. Returns {} for None. Values are returned but never emitted here.
    """
    if source is None:
        return {}
    if hasattr(source, "read"):
        text = source.read()
    else:
        try:
            with open(source, encoding="utf-8") as handle:
                text = handle.read()
        except (OSError, IOError):
            return {}
    result = {}
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if stripped.startswith("export "):
            stripped = stripped[len("export ") :].strip()
        if "=" not in stripped:
            continue
        key, _, value = stripped.partition("=")
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key:
            result[key] = value
    return result


def paypal_names_present(mapping):
    """Return {'present': [...], 'missing': [...]} - names only, no values."""
    present = [name for name in PAYPAL_NAMES if mapping.get(name)]
    missing = [name for name in PAYPAL_NAMES if not mapping.get(name)]
    return {"present": present, "missing": missing}
