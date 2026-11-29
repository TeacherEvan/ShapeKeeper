"""Canonical product pricing for ShapeKeeper.

The source of truth is USD 1.00. Each payment rail charges the equivalent
amount in its own currency using a configured FX rate; never a client-side
value. Missing or invalid rates fail closed.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Mapping

BASE_AMOUNT_USD = Decimal("1.00")
ZERO_DECIMAL_CURRENCIES = frozenset({"BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "PYG", "RWF", "UGX", "VND", "VUV", "XAF", "XOF", "XPF"})


class PricingError(Exception):
    """A local-currency price could not be derived safely."""


@dataclass(frozen=True)
class Price:
    amount: str
    currency_code: str


BASE_USD = Price("1.00", "USD")


def _format(amount: Decimal, exponent: int) -> str:
    quantum = Decimal(1).scaleb(-exponent)
    rounded = amount.quantize(quantum, rounding=ROUND_HALF_UP)
    return f"{rounded:.{exponent}f}"


def price_from_usd(
    amount_usd: Decimal | str | int,
    currency: str,
    env: Mapping[str, str] | None = None,
) -> Price:
    """Convert a canonical USD amount into a rail currency, fail-closed."""
    code = str(currency or "USD").strip().upper() or "USD"
    try:
        amount = Decimal(str(amount_usd))
    except InvalidOperation as exc:
        raise PricingError("donation amount must be a decimal number") from exc
    if amount <= 0:
        raise PricingError("donation amount must be positive")

    if code == "USD":
        return Price(_format(amount, 2), "USD")

    env = os.environ if env is None else env
    key = f"SHAPEKEEPER_FX_{code}"
    raw = str(env.get(key, "")).strip()
    if not raw:
        raise PricingError(f"{key} is required for {code} pricing")
    try:
        rate = Decimal(raw)
    except InvalidOperation as exc:
        raise PricingError(f"{key} must be a decimal number") from exc
    if rate <= 0:
        raise PricingError(f"{key} must be positive")

    exponent = 0 if code in ZERO_DECIMAL_CURRENCIES else 2
    return Price(_format(amount * rate, exponent), code)


def price_for(currency: str, env: Mapping[str, str] | None = None) -> Price:
    return price_from_usd(BASE_AMOUNT_USD, currency, env)
