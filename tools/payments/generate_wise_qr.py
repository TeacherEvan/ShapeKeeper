#!/usr/bin/env python3
"""Regenerate assets/wise-tip-qr.png from config.js.

The URL in config.js is the source of truth. This script refuses to write a QR
for a missing, non-HTTPS, non-wise.com or lookalike URL. No credentials are read.
Requires `segno` in the Python environment used to run it.
"""
import pathlib
import re
import sys
from urllib.parse import urlparse

ROOT = pathlib.Path(__file__).resolve().parents[2]
CONFIG = ROOT / "config.js"
OUTPUT = ROOT / "assets" / "wise-tip-qr.png"


def configured_url():
    text = CONFIG.read_text(encoding="utf-8")
    match = re.search(r"window\.WISE_DONATION_URL\s*=\s*'([^']*)'", text)
    return match.group(1) if match else ""


def validate(url):
    if not url:
        return False, "WISE_DONATION_URL is empty"
    parsed = urlparse(url)
    if parsed.scheme != "https":
        return False, "URL must be HTTPS"
    if parsed.hostname != "wise.com":
        return False, f"unexpected host: {parsed.hostname!r}"
    if not parsed.path.startswith("/pay/me/"):
        return False, "path must start with /pay/me/"
    if parsed.username or parsed.password:
        return False, "URL must not contain userinfo"
    return True, ""


def main():
    url = configured_url()
    ok, reason = validate(url)
    if not ok:
        print(f"refusing to generate QR: {reason}")
        return 1

    try:
        import importlib

        segno = importlib.import_module("segno")
    except ImportError:
        print("segno is required: python3 -m pip install segno")
        return 1

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    qr = segno.make(url, error="m")
    qr.save(OUTPUT, kind="png", scale=8, border=4, dark="#141414", light="#ffffff")
    print(f"wrote {OUTPUT.relative_to(ROOT)} for {url}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
