"""PayPal donation orders for ShapeKeeper.

Donations buy nothing: no unlock, badge, status or perk. The canonical amount
is USD; the server converts it to the configured rail currency and stores the
expected amount before accepting a webhook. Client-submitted totals are never
trusted.
"""

from __future__ import annotations

import sqlite3
import threading
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path
from typing import Any, Mapping

from paypal_adapter import PayPalClient
from pricing import Price, PricingError, price_from_usd

CAPTURE_EVENT = "PAYMENT.CAPTURE.COMPLETED"
MIN_DONATION_USD = Decimal("1.00")
MAX_DONATION_USD = Decimal("1000.00")


class DonationError(Exception):
    """A donation request was invalid or could not be recorded safely."""


@dataclass(frozen=True)
class DonationResult:
    ok: bool
    reason: str
    event_id: str | None = None
    reference_id: str | None = None
    amount: Price | None = None
    capture_id: str | None = None


class InMemoryDonationStore:
    """Test-only expectation store; use SQLiteDonationStore in production."""

    def __init__(self) -> None:
        self._expected: dict[str, Price] = {}
        self._settled: dict[str, str] = {}
        self._events: set[str] = set()

    def put(self, reference_id: str, price: Price) -> None:
        if reference_id in self._expected and self._expected[reference_id] != price:
            raise DonationError("reference_conflict")
        self._expected[reference_id] = price

    def get(self, reference_id: str) -> Price | None:
        return self._expected.get(reference_id)

    def is_event_seen(self, event_id: str) -> bool:
        return event_id in self._events

    def mark_settled(self, reference_id: str, event_id: str) -> bool:
        if reference_id not in self._expected or reference_id in self._settled:
            return False
        self._settled[reference_id] = event_id
        self._events.add(event_id)
        return True


class SQLiteDonationStore:
    """Persistent expectation + idempotency store for hosted donation webhooks."""

    def __init__(self, path: str | Path) -> None:
        self._lock = threading.RLock()
        self._conn = sqlite3.connect(str(path), check_same_thread=False)
        self._conn.execute(
            """
            CREATE TABLE IF NOT EXISTS donation_expectations (
                reference_id TEXT PRIMARY KEY,
                amount TEXT NOT NULL,
                currency_code TEXT NOT NULL,
                settled_event_id TEXT,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        self._conn.execute(
            "CREATE UNIQUE INDEX IF NOT EXISTS idx_donations_settled_event_id "
            "ON donation_expectations(settled_event_id) WHERE settled_event_id IS NOT NULL"
        )
        self._conn.commit()

    def close(self) -> None:
        with self._lock:
            self._conn.close()

    def __enter__(self) -> "SQLiteDonationStore":
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        self.close()

    def put(self, reference_id: str, price: Price) -> None:
        with self._lock:
            try:
                self._conn.execute(
                    "INSERT INTO donation_expectations (reference_id, amount, currency_code) VALUES (?, ?, ?)",
                    (reference_id, price.amount, price.currency_code),
                )
                self._conn.commit()
            except sqlite3.IntegrityError:
                row = self._conn.execute(
                    "SELECT amount, currency_code FROM donation_expectations WHERE reference_id = ?",
                    (reference_id,),
                ).fetchone()
                if row is not None and (row[0], row[1]) != (price.amount, price.currency_code):
                    raise DonationError("reference_conflict") from None

    def get(self, reference_id: str) -> Price | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT amount, currency_code FROM donation_expectations WHERE reference_id = ?",
                (reference_id,),
            ).fetchone()
            return None if row is None else Price(row[0], row[1])

    def is_event_seen(self, event_id: str) -> bool:
        with self._lock:
            row = self._conn.execute(
                "SELECT 1 FROM donation_expectations WHERE settled_event_id = ? LIMIT 1",
                (event_id,),
            ).fetchone()
            return row is not None

    def mark_settled(self, reference_id: str, event_id: str) -> bool:
        with self._lock:
            try:
                cur = self._conn.execute(
                    "UPDATE donation_expectations SET settled_event_id = ? "
                    "WHERE reference_id = ? AND settled_event_id IS NULL",
                    (event_id, reference_id),
                )
                self._conn.commit()
                return cur.rowcount > 0
            except sqlite3.IntegrityError:
                self._conn.rollback()
                return False


def create_donation_order(
    client: PayPalClient,
    store: InMemoryDonationStore | SQLiteDonationStore,
    reference_id: str,
    amount_usd: str | Decimal | int,
    *,
    env: Mapping[str, str] | None = None,
    min_usd: Decimal = MIN_DONATION_USD,
    max_usd: Decimal = MAX_DONATION_USD,
) -> dict[str, str]:
    """Create a hosted PayPal donation order with a server-validated amount."""
    reference = str(reference_id or "").strip()
    if not reference:
        raise DonationError("missing_reference")

    try:
        canonical = price_from_usd(amount_usd, "USD", {})
    except PricingError as exc:
        raise DonationError(str(exc)) from exc
    value = Decimal(canonical.amount)
    if value < min_usd:
        raise DonationError("below_minimum")
    if value > max_usd:
        raise DonationError("above_maximum")

    try:
        rail_price = price_from_usd(canonical.amount, client.config.price.currency_code, env)
    except PricingError as exc:
        raise DonationError(str(exc)) from exc

    store.put(reference, rail_price)
    payload = client.post_json(
        "/v2/checkout/orders",
        {
            "intent": "CAPTURE",
            "purchase_units": [
                {
                    "reference_id": reference,
                    "custom_id": reference,
                    "invoice_id": reference,
                    "description": "ShapeKeeper donation — no goods or services, no perks",
                    "amount": {
                        "currency_code": rail_price.currency_code,
                        "value": rail_price.amount,
                    },
                }
            ],
        },
    )
    approve = next(
        (link.get("href") for link in payload.get("links", []) if link.get("rel") == "approve"),
        None,
    )
    if not payload.get("id") or not PayPalClient._is_safe_approve_url(approve):
        raise DonationError("incomplete_order_response")

    return {
        "id": str(payload["id"]),
        "approve_url": str(approve),
        "amount": rail_price.amount,
        "currency_code": rail_price.currency_code,
    }


def authorize_donation_capture(
    event: Mapping[str, Any],
    store: InMemoryDonationStore | SQLiteDonationStore,
) -> DonationResult:
    """Authorize a CAPTURE.COMPLETED webhook against the stored expectation."""
    if event.get("event_type") != CAPTURE_EVENT:
        return DonationResult(False, "wrong_event_type")
    event_id = str(event.get("id") or "").strip()
    if not event_id:
        return DonationResult(False, "missing_event_id")
    if store.is_event_seen(event_id):
        return DonationResult(False, "duplicate_event", event_id)

    resource = event.get("resource") or {}
    if not isinstance(resource, dict):
        return DonationResult(False, "bad_resource", event_id)
    reference = str(resource.get("custom_id") or resource.get("invoice_id") or "").strip()
    if not reference:
        return DonationResult(False, "missing_reference", event_id)
    expected = store.get(reference)
    if expected is None:
        return DonationResult(False, "unknown_order", event_id, reference)

    amount = resource.get("amount") or {}
    if not isinstance(amount, dict):
        return DonationResult(False, "bad_amount", event_id, reference)
    if str(amount.get("value")) != expected.amount:
        return DonationResult(False, "wrong_amount", event_id, reference)
    if amount.get("currency_code") != expected.currency_code:
        return DonationResult(False, "wrong_currency", event_id, reference)
    if resource.get("status") != "COMPLETED":
        return DonationResult(False, "wrong_status", event_id, reference)

    if not store.mark_settled(reference, event_id):
        return DonationResult(False, "duplicate_order", event_id, reference)
    return DonationResult(
        True,
        "ok",
        event_id,
        reference,
        expected,
        str(resource.get("id") or "") or None,
    )
