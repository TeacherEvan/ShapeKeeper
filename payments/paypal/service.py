"""PayPal payment orchestration for the ShapeKeeper USD 1.00 one-off unlock.

Signed webhook verification is the sole authority that changes an order to
`paid`. A redirect from the buyer's browser can never issue a key.

The price is the single anchor in payments.pricing (USD 1.00). Non-USD values
are display-only projections; PayPal always settles the anchor amount.
"""

import secrets
import uuid

from .config import PayPalConfig
from .signature import verify_webhook_signature
from payments.pricing import format_amount
from payments.zapper.licence import derive_licence_key, hash_licence
from payments.zapper.store import OrderStore, hash_claim

# Server-side price: the canonical anchor, never a browser-supplied amount.
PRODUCTS = {
    "shapekeeper-unlock": {"name": "ShapeKeeper Levels 20-100 (permanent unlock)"}
}


class PaymentError(ValueError):
    """A request failed validation or referenced an unknown order."""


class PaymentService:
    def __init__(self, config: PayPalConfig, client, store: OrderStore):
        self.config = config
        self.client = client
        self.store = store

    def checkout(self, product_id):
        product = PRODUCTS.get(product_id)
        if not product:
            raise PaymentError(f"Unknown product: {product_id}")

        order_id = str(uuid.uuid4())
        claim_token = secrets.token_urlsafe(32)
        amount = self.config.price_cents
        display = self.config.display()
        self.store.create(order_id, product_id, amount, hash_claim(claim_token))

        try:
            paypal_order = self.client.create_order(order_id, amount)
        except Exception as exc:
            self.store.mark_failed(order_id, "")
            raise PaymentError(str(exc)) from exc

        self.store.set_session_id(order_id, paypal_order["id"])
        return {
            "orderId": order_id,
            "claimToken": claim_token,
            "paypalOrderId": paypal_order["id"],
            "redirectUrl": paypal_order["approveUrl"],
            "amountCents": amount,
            "currency": self.config.currency,
            "displayAmountCents": display.amount_cents,
            "displayCurrency": display.currency,
            "status": "pending",
        }

    def handle_webhook(self, headers, event):
        if not verify_webhook_signature(self.client, headers, event):
            raise PaymentError("Invalid or unverifiable webhook signature")

        event_type = str(event.get("event_type", ""))
        resource = event.get("resource") or {}
        if not isinstance(resource, dict):
            return {"status": "ignored", "reason": "bad-resource"}

        custom_id = resource.get("custom_id")
        related_order_id = ((resource.get("supplementary_data") or {}).get("related_ids") or {}).get("order_id")
        capture_or_order_id = resource.get("id")

        order = None
        if custom_id:
            order = self.store.get(str(custom_id))
        if not order and related_order_id:
            order = self._order_for_paypal_id(related_order_id)
        if not order and capture_or_order_id:
            order = self._order_for_paypal_id(capture_or_order_id)

        if not order:
            # Unrelated event (e.g. a capture on an order we did not create).
            # Acknowledge, never issue a key.
            return {"status": "ignored", "reason": "unknown-order"}

        # Only a completed capture proves money moved. Approval is not payment:
        # capture can still fail (INSTRUMENT_DECLINED) or sit PENDING (eCheck/review).
        if event_type == "PAYMENT.CAPTURE.COMPLETED":
            capture_status = str(resource.get("status") or "").upper()
            if capture_status != "COMPLETED":
                return {"orderId": order["order_id"], "status": "ignored", "reason": "capture-pending"}

            amount = resource.get("amount")
            expected_value = format_amount(self.config.currency, order["amount_cents"])
            if (
                not isinstance(amount, dict)
                or str(amount.get("value")) != expected_value
                or str(amount.get("currency_code") or "").upper() != self.config.currency.upper()
            ):
                raise PaymentError("Capture amount or currency mismatch")

            if order["status"] == "paid":
                return {"orderId": order["order_id"], "status": "already-paid"}
            key = derive_licence_key(self.config.licence_secret, order["order_id"])
            capture_id = str(capture_or_order_id or "")
            changed = self.store.mark_paid(order["order_id"], capture_id, hash_licence(key))
            if not changed:
                return {"orderId": order["order_id"], "status": "already-paid"}
            return {"orderId": order["order_id"], "status": "paid", "licenceKey": key}

        return {"orderId": order["order_id"], "status": "ignored", "reason": "event-type"}

    def _order_for_paypal_id(self, paypal_order_id):
        if not paypal_order_id:
            return None
        return self.store.get_by_session_id(str(paypal_order_id))

    def order_status(self, order_id, claim_token):
        order = self.store.get(order_id) if isinstance(order_id, str) else None
        if not order or not self.store.claim_matches(order, str(claim_token or "")):
            raise PaymentError("Unknown order or invalid claim token")
        result = {"orderId": order_id, "status": order["status"]}
        if order["status"] == "paid":
            result["licenceKey"] = derive_licence_key(self.config.licence_secret, order_id)
        return result
