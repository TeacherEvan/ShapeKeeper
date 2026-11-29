"""Configuration for the PayPal Orders v2 rail.

All secrets come from the environment; no key is ever written to the repo.
This desk holds no credential value - only the variable NAMES are required here.
"""

import os
from dataclasses import dataclass

REQUIRED = (
    "PAYPAL_CLIENT_ID",
    "PAYPAL_CLIENT_SECRET",
    "PAYPAL_WEBHOOK_ID",
    "PAYPAL_LICENCE_SECRET",
)

_LIVE_BASE = "https://api-m.paypal.com"
_SANDBOX_BASE = "https://api-m.sandbox.paypal.com"


@dataclass(frozen=True)
class PayPalConfig:
    client_id: str
    client_secret: str
    webhook_id: str
    licence_secret: str
    return_url: str = "https://shape-keeper.vercel.app/"
    cancel_url: str = "https://shape-keeper.vercel.app/donate.html"
    db_path: str = "paypal-orders.sqlite3"
    mode: str = "sandbox"
    timeout_seconds: int = 15

    @property
    def base_url(self):
        return _LIVE_BASE if str(self.mode).lower() == "live" else _SANDBOX_BASE

    @classmethod
    def from_env(cls, environ=None):
        env = os.environ if environ is None else environ
        missing = [name for name in REQUIRED if not env.get(name)]
        if missing:
            raise ValueError(f"Missing required environment variables: {', '.join(missing)}")
        return cls(
            client_id=env["PAYPAL_CLIENT_ID"],
            client_secret=env["PAYPAL_CLIENT_SECRET"],
            webhook_id=env["PAYPAL_WEBHOOK_ID"],
            licence_secret=env["PAYPAL_LICENCE_SECRET"],
            return_url=env.get("PAYPAL_RETURN_URL", "https://shape-keeper.vercel.app/"),
            cancel_url=env.get("PAYPAL_CANCEL_URL", "https://shape-keeper.vercel.app/donate.html"),
            db_path=env.get("PAYPAL_DB_PATH", "paypal-orders.sqlite3"),
            mode=env.get("PAYPAL_MODE", "sandbox"),
            timeout_seconds=int(env.get("PAYPAL_TIMEOUT_SECONDS", "15")),
        )

    @classmethod
    def configured_names(cls, environ=None):
        """Return which required names are present. Never returns values."""
        env = os.environ if environ is None else environ
        return tuple(name for name in REQUIRED if env.get(name))
