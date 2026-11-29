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

# PayPal REST settlement/holding currencies (developer.paypal.com/reference/currency-codes,
# verified 2026-11-30). ZAR is NOT among them: it is limited-release presentment only.
SUPPORTED_CURRENCIES = frozenset(
    {
        "AUD", "BRL", "CAD", "CNY", "CZK", "DKK", "EUR", "HKD", "HUF",
        "ILS", "JPY", "MYR", "MXN", "TWD", "NZD", "NOK", "PHP", "PLN",
        "GBP", "SGD", "SEK", "CHF", "THB", "USD",
    }
)
ZERO_DECIMAL_CURRENCIES = frozenset({"HUF", "JPY", "TWD"})


def format_amount(currency, amount_cents):
    """Render minor units as the decimal STRING PayPal expects (never a float).

    Zero-decimal currencies (HUF/JPY/TWD) reject fractional notation.
    """
    cents = int(amount_cents)
    if cents <= 0:
        raise ValueError("amount must be positive")
    code = str(currency).upper()
    if code in ZERO_DECIMAL_CURRENCIES:
        major = cents // 100
        if cents % 100:
            raise ValueError(f"{code} has no minor units; amount {cents} is not representable")
        return str(major)
    return f"{cents / 100:.2f}"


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
    currency: str = "USD"
    price_cents: int = 1800

    def __post_init__(self):
        if str(self.currency).upper() not in SUPPORTED_CURRENCIES:
            raise ValueError(
                f"Unsupported PayPal settlement currency: {self.currency}. "
                "Use a supported settlement currency and store any display FX separately."
            )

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
            currency=env.get("PAYPAL_CURRENCY", "USD").upper(),
            price_cents=int(env.get("PAYPAL_PRICE_CENTS", "1800")),
        )

    @classmethod
    def configured_names(cls, environ=None):
        """Return which required names are present. Never returns values."""
        env = os.environ if environ is None else environ
        return tuple(name for name in REQUIRED if env.get(name))
