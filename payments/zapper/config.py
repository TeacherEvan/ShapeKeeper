"""Configuration for the Zapper checkout service.

All secrets come from the environment; no key is ever written to the repo.
"""

import os
import urllib.parse
from dataclasses import dataclass, field

REQUIRED = (
    "ZAPPER_MERCHANT_ID",
    "ZAPPER_SITE_ID",
    "ZAPPER_API_KEY",
    "ZAPPER_LICENCE_SECRET",
)


def _is_safe_endpoint_url(url: str) -> bool:
    parsed = urllib.parse.urlparse(str(url))
    if parsed.username is not None or parsed.password is not None:
        return False
    if parsed.scheme == "https" and bool(parsed.hostname):
        return True
    if parsed.scheme == "http" and parsed.hostname in ("localhost", "127.0.0.1"):
        return True
    return False


@dataclass(frozen=True)
class ZapperConfig:
    merchant_id: str
    site_id: str
    api_key: str = field(repr=False)
    notification_url: str
    return_url: str
    cancel_url: str
    origin: str
    licence_secret: str = field(repr=False)
    db_path: str = "zapper-orders.sqlite3"
    base_url: str = "https://gateway.zapper.com/api/v3.1"
    timeout_seconds: int = 15

    def __post_init__(self):
        for label, url in (
            ("base_url", self.base_url),
            ("return_url", self.return_url),
            ("cancel_url", self.cancel_url),
            ("origin", self.origin),
            ("notification_url", self.notification_url),
        ):
            if not _is_safe_endpoint_url(url):
                raise ValueError(f"Unsupported Zapper {label}: must use https or localhost")

    @classmethod
    def from_env(cls, environ=None):
        env = os.environ if environ is None else environ
        missing = [name for name in REQUIRED if not env.get(name)]
        if missing:
            raise ValueError(f"Missing required environment variables: {', '.join(missing)}")
        return cls(
            merchant_id=env["ZAPPER_MERCHANT_ID"],
            site_id=env["ZAPPER_SITE_ID"],
            api_key=env["ZAPPER_API_KEY"],
            licence_secret=env["ZAPPER_LICENCE_SECRET"],
            notification_url=env.get("ZAPPER_NOTIFICATION_URL", "http://localhost:8001/webhook"),
            return_url=env.get("ZAPPER_RETURN_URL", "https://shape-keeper.vercel.app/"),
            cancel_url=env.get("ZAPPER_CANCEL_URL", "https://shape-keeper.vercel.app/donate.html"),
            origin=env.get("ZAPPER_ORIGIN", "https://shape-keeper.vercel.app"),
            db_path=env.get("ZAPPER_DB_PATH", "zapper-orders.sqlite3"),
            base_url=env.get("ZAPPER_BASE_URL", "https://gateway.zapper.com/api/v3.1"),
            timeout_seconds=int(env.get("ZAPPER_TIMEOUT_SECONDS", "15")),
        )
