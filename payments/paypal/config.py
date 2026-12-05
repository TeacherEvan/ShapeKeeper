"""Configuration for the PayPal Orders v2 rail.

All secrets come from the environment; no key is ever written to the repo.
This desk holds no credential value - only the variable NAMES are required here.

Settlement is USD 1.00 (payments.pricing.BASE_PRICE_CENTS). Any non-USD currency
is display-only, derived from PAYPAL_DISPLAY_RATE - never sent to PayPal.
"""

import os
import urllib.parse
from dataclasses import dataclass, field
from decimal import Decimal

from payments.pricing import BASE_CURRENCY, BASE_PRICE_CENTS, display_price


def _is_safe_endpoint_url(url: str) -> bool:
    parsed = urllib.parse.urlparse(str(url))
    if parsed.username is not None or parsed.password is not None:
        return False
    if parsed.scheme == "https" and bool(parsed.hostname):
        return True
    if parsed.scheme == "http" and parsed.hostname in ("localhost", "127.0.0.1"):
        return True
    return False

REQUIRED = (
    "PAYPAL_CLIENT_ID",
    "PAYPAL_CLIENT_SECRET",
    "PAYPAL_WEBHOOK_ID",
    "PAYPAL_LICENCE_SECRET",
)

_LIVE_BASE = "https://api-m.paypal.com"
_SANDBOX_BASE = "https://api-m.sandbox.paypal.com"

# PayPal REST settlement/holding currencies (developer.paypal.com/reference/currency-codes,
# verified 2026-11-30). ZAR is NOT among them: it is limited-release presentment only.
SUPPORTED_CURRENCIES = frozenset(
    {
        "AUD", "BRL", "CAD", "CNY", "CZK", "DKK", "EUR", "HKD", "HUF",
        "ILS", "JPY", "MYR", "MXN", "TWD", "NZD", "NOK", "PHP", "PLN",
        "GBP", "SGD", "SEK", "CHF", "THB", "USD",
    }
)


@dataclass(frozen=True)
class PayPalConfig:
    client_id: str
    client_secret: str = field(repr=False)
    webhook_id: str
    licence_secret: str = field(repr=False)
    return_url: str = "https://shape-keeper.vercel.app/"
    cancel_url: str = "https://shape-keeper.vercel.app/donate.html"
    db_path: str = "paypal-orders.sqlite3"
    mode: str = "sandbox"
    timeout_seconds: int = 15
    currency: str = BASE_CURRENCY
    price_cents: int = BASE_PRICE_CENTS
    display_currency: str = BASE_CURRENCY
    display_rate: Decimal = Decimal("1")

    def __post_init__(self):
        if str(self.mode).lower() not in ("sandbox", "live"):
            raise ValueError(f"Unsupported PayPal mode: {self.mode}")
        for label, url in (("return_url", self.return_url), ("cancel_url", self.cancel_url)):
            if not _is_safe_endpoint_url(url):
                raise ValueError(f"Unsupported PayPal {label}: must use https or localhost")
        if str(self.currency).upper() not in SUPPORTED_CURRENCIES:
            raise ValueError(
                f"Unsupported PayPal settlement currency: {self.currency}. "
                "Use a supported settlement currency and store any display FX separately."
            )
        # Validate the display rate at construction; invalid rates fail closed.
        display_price(self.display_rate, self.display_currency, self.price_cents)

    @property
    def base_url(self):
        return _LIVE_BASE if str(self.mode).lower() == "live" else _SANDBOX_BASE

    def display(self):
        """Return the buyer-facing DisplayPrice; settlement stays USD."""
        return display_price(self.display_rate, self.display_currency, self.price_cents)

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
            currency=env.get("PAYPAL_CURRENCY", BASE_CURRENCY).upper(),
            price_cents=int(env.get("PAYPAL_PRICE_CENTS", str(BASE_PRICE_CENTS))),
            display_currency=env.get("PAYPAL_DISPLAY_CURRENCY", BASE_CURRENCY).upper(),
            display_rate=Decimal(env.get("PAYPAL_DISPLAY_RATE", "1")),
        )

    @classmethod
    def configured_names(cls, environ=None):
        """Return which required names are present. Never returns values."""
        env = os.environ if environ is None else environ
        return tuple(name for name in REQUIRED if env.get(name))
