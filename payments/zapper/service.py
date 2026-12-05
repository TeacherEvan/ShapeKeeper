"""Zapper payment orchestration for the ShapeKeeper R18 one-off unlock.

The signed webhook is the sole authority that changes an order to `paid`.
A GET from the payment API may report a status but can never issue a key.
"""

import secrets
import uuid

from .client import ZapperError
from .config import ZapperConfig
from .licence import derive_licence_key, hash_licence
from .signature import signature_is_valid
from .store import OrderStore, hash_claim

# Product price is fixed server-side. A browser can never name its own amount.
PRODUCTS = {
    "shapekeeper-unlock": {
        "name": "ShapeKeeper Levels 20-100 (permanent unlock)",
        "amount_cents": 1800,  # R18
    }
}


class PaymentError(ValueError):
    """A request failed validation or referenced an unknown order."""


class PaymentService:
    def __init__(self, config: ZapperConfig, client, store: OrderStore):
        self.config = config
        self.client = client
        self.store = store

    def checkout(self, product_id):
        product = PRODUCTS.get(product_id)
        if not product:
            raise PaymentError(f"Unknown product: {product_id}")

        order_id = str(uuid.uuid4())
        claim_token = secrets.token_urlsafe(32)

        # Reserve the order first: if Zapper's response is lost, the ledger
        # still records the attempt and the callback can find its order.
        self.store.create(order_id, product_id, product["amount_cents"], hash_claim(claim_token))
        try:
            response = self.client.create_session(
                order_id, product["amount_cents"], self.config.notification_url
            )
        except ZapperError as exc:
            self.store.mark_failed(order_id, "")
            raise PaymentError(str(exc)) from exc

        self.store.set_session_id(order_id, response["sessionId"])

        return {
            "orderId": order_id,
            "claimToken": claim_token,
            "sessionId": response["sessionId"],
            "redirectUrl": response["redirectUrl"],
            "amountCents": product["amount_cents"],
            "currency": "ZAR",
            "status": "pending",
        }

    def handle_webhook(self, notification):
        signature = notification.get("signature")
        if not signature_is_valid(self.config.api_key, notification, signature):
            raise PaymentError("Invalid webhook signature")

        def normalise(value):
            return str(value).strip().lower()

        # The notification model also carries an API-level ResponseStatus.
        # A gateway-level failure is not a payment decision: acknowledge it so
        # Zapper stops retrying, but never let it write to the ledger.
        api_status = notification.get("status")
        if api_status is not None and normalise(api_status) not in {"1", "success"}:
            return {"status": "ignored", "reason": "api_status"}

        order_id = notification.get("merchantOrderId")
        order = self.store.get(order_id) if isinstance(order_id, str) else None
        if not order:
            raise PaymentError("Unknown merchantOrderId")

        if str(notification.get("currencyISOCode", "")) != "ZAR":
            raise PaymentError("Unexpected currency")
        if not order.get("session_id") or str(notification.get("sessionId", "")) != str(order.get("session_id", "")):
            raise PaymentError("sessionId does not match order")
        if str(notification.get("amount")) != str(order["amount_cents"]):
            raise PaymentError("Amount does not match order")

        payment_reference = str(notification.get("paymentReference", ""))
        status = normalise(notification.get("paymentStatus", ""))

        # The docs' table names 1/2, while their example bodies use the strings
        # "Success"/"Failed". Both are valid wire representations.
        if status in {"1", "success"}:
            if order["status"] == "paid":
                return {"orderId": order_id, "status": "already-paid"}
            if order["status"] != "pending":
                return {
                    "orderId": order_id,
                    "status": "ignored",
                    "reason": f"terminal-{order['status']}",
                }
            key = derive_licence_key(self.config.licence_secret, order_id)
            changed = self.store.mark_paid(order_id, payment_reference, hash_licence(key))
            if not changed:
                return {"orderId": order_id, "status": "already-paid"}
            return {
                "orderId": order_id,
                "status": "paid",
                "licenceKey": key,
            }
        if status in {"2", "failed"}:
            self.store.mark_failed(order_id, payment_reference)
            return {"orderId": order_id, "status": "failed"}

        # Unknown payment decisions are acknowledged, never paid and never
        # rejected: a 400 here would make Zapper retry a notification we can
        # never fulfil.
        return {"orderId": order_id, "status": "ignored", "reason": "payment_status"}

    def order_status(self, order_id, claim_token):
        order = self.store.get(order_id) if isinstance(order_id, str) else None
        if not order or not self.store.claim_matches(order, str(claim_token or "")):
            raise PaymentError("Unknown order or invalid claim token")

        result = {"orderId": order_id, "status": order["status"]}
        if order["status"] == "paid":
            result["licenceKey"] = derive_licence_key(self.config.licence_secret, order_id)
        return result
