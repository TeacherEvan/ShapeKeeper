"""Canonical price and display-only FX projection for ShapeKeeper.

One anchor: USD 1.00 (100 cents). Every rail settles that anchor. Any other
currency is a *display* value derived from a configured rate - never a
re-pricing, and never an amount supplied by the browser.

Conversion uses Decimal with ROUND_HALF_UP; no float ever reaches the wire.
"""

from dataclasses import dataclass
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

BASE_CURRENCY = "USD"
BASE_PRICE_CENTS = 100  # $1.00 - the single source of truth

ZERO_DECIMAL_CURRENCIES = frozenset({"HUF", "JPY", "TWD"})


def minor_units_per(currency):
    """1 for zero-decimal currencies, 100 otherwise."""
    return 1 if str(currency).upper() in ZERO_DECIMAL_CURRENCIES else 100


def format_amount(currency, amount_cents):
    """Render minor units as the decimal STRING PayPal expects (never a float).

    Zero-decimal currencies (HUF/JPY/TWD) reject fractional notation.
    """
    cents = int(amount_cents)
    if cents <= 0:
        raise ValueError("amount must be positive")
    if minor_units_per(currency) == 1:
        major, remainder = divmod(cents, 100)
        if remainder:
            raise ValueError(f"{currency} has no minor units; {cents} is not representable")
        return str(major)
    return f"{cents / 100:.2f}"


@dataclass(frozen=True)
class DisplayPrice:
    """What the buyer sees. Never what PayPal settles."""

    currency: str
    amount_cents: int


def display_price(rate, currency=BASE_CURRENCY, base_cents=BASE_PRICE_CENTS):
    """Project the USD anchor into a display currency.

    `rate` is units of `currency` per 1 USD. Settlement is unaffected: it is
    always `base_cents` in USD. Returns minor units of the display currency.
    """
    try:
        value = Decimal(str(rate))
    except (InvalidOperation, ValueError, TypeError) as exc:
        raise ValueError(f"Invalid display rate: {rate!r}") from exc
    if not value.is_finite() or value <= 0:
        raise ValueError("Display rate must be positive and finite")

    # Storage convention everywhere in this repo is US-style cents (1/100 of the
    # major unit), including zero-decimal display currencies. format_amount then
    # enforces that zero-decimal values are whole major units at the wire.
    cents = (value * Decimal(int(base_cents))).quantize(
        Decimal("1"), rounding=ROUND_HALF_UP
    )
    return DisplayPrice(
        currency=str(currency).upper(),
        amount_cents=int(cents),
    )
