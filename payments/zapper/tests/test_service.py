"""Service tests: money, idempotency, and the licence never stored in plain text."""

import hashlib
import unittest

from payments.zapper.client import ZapperError
from payments.zapper.config import ZapperConfig
from payments.zapper.licence import derive_licence_key, hash_licence
from payments.zapper.service import PaymentError, PaymentService
from payments.zapper.signature import compute_signature
from payments.zapper.store import OrderStore


def make_config(db_path=":memory:"):
    return ZapperConfig(
        merchant_id="8712",
        site_id="8727",
        api_key="site-key",
        notification_url="https://shop.example/api/zapper/webhook",
        return_url="https://shop.example/return",
        cancel_url="https://shop.example/cancel",
        origin="https://shape-keeper.vercel.app",
        licence_secret="test-licence-secret",
        db_path=db_path,
    )


class FakeClient:
    def __init__(self, result):
        self.result = result
        self.calls = []

    def create_session(self, order_id, amount_cents, notification_url):
        self.calls.append((order_id, amount_cents, notification_url))
        return dict(
            self.result,
            sessionId=f"session-{order_id}",
            redirectUrl=f"https://zapper.example/pay?session={order_id}",
        )

    def get_payment(self, session_id):
        return {"status": "Success", "paymentStatus": "0"}


def notification(order_id, amount=1800, status="1", reference="PAY-1"):
    return {
        "sessionId": f"session-{order_id}",
        "amount": amount,
        "currencyISOCode": "ZAR",
        "merchantOrderId": order_id,
        "paymentReference": reference,
        "paymentStatus": status,
        "paymentUTCDate": "2026-11-28T02:00:00.000Z",
        "userMessage": "",
    }


def signed(payload):
    return dict(payload, signature=compute_signature("site-key", payload))


class FakeFailingClient:
    def create_session(self, order_id, amount_cents, notification_url):
        raise ZapperError("gateway down")


class CheckoutTests(unittest.TestCase):
    def test_rejects_unknown_product(self):
        store = OrderStore(make_config().db_path)
        self.addCleanup(store.close)
        service = PaymentService(make_config(), FakeClient({}), store)
        with self.assertRaises(PaymentError):
            service.checkout("not-a-product")

    def test_gateway_failure_marks_order_failed(self):
        cfg = make_config()
        store = OrderStore(cfg.db_path)
        self.addCleanup(store.close)
        service = PaymentService(cfg, FakeFailingClient(), store)
        with self.assertRaises(PaymentError):
            service.checkout("shapekeeper-unlock")
        self.assertEqual(store.count(), 1)
        self.assertEqual(store.all_orders()[0]["status"], "failed")

    def test_creates_pending_order_and_returns_redirect(self):
        cfg = make_config()
        store = OrderStore(cfg.db_path)
        self.addCleanup(store.close)
        client = FakeClient({"status": "Success", "errors": []})
        service = PaymentService(cfg, client, store)

        result = service.checkout("shapekeeper-unlock")

        self.assertEqual(result["status"], "pending")
        self.assertTrue(result["redirectUrl"].startswith("https://zapper.example/pay"))
        order = store.get(result["orderId"])
        self.assertEqual(order["status"], "pending")
        self.assertEqual(order["amount_cents"], 1800)
        self.assertEqual(client.calls[0][1], 1800)
        self.assertEqual(len(result["claimToken"]), 43)


class WebhookTests(unittest.TestCase):
    def setUp(self):
        self.cfg = make_config()
        self.store = OrderStore(self.cfg.db_path)
        self.addCleanup(self.store.close)
        self.service = PaymentService(self.cfg, FakeClient({"status": "Success", "errors": []}), self.store)
        self.checkout = self.service.checkout("shapekeeper-unlock")

    def test_valid_payment_marks_paid_and_issues_licence(self):
        payload = signed(notification(self.checkout["orderId"]))
        result = self.service.handle_webhook(payload)

        self.assertEqual(result["status"], "paid")
        self.assertTrue(result["licenceKey"].startswith("SK-"))
        self.assertEqual(result["licenceKey"], derive_licence_key("test-licence-secret", self.checkout["orderId"]))
        order = self.store.get(self.checkout["orderId"])
        self.assertEqual(order["status"], "paid")
        self.assertNotEqual(order["licence_hash"], result["licenceKey"])
        self.assertEqual(order["licence_hash"], hash_licence(result["licenceKey"]))

    def test_replayed_webhook_is_idempotent(self):
        payload = signed(notification(self.checkout["orderId"]))
        first = self.service.handle_webhook(payload)
        second = self.service.handle_webhook(payload)
        self.assertEqual(first["status"], "paid")
        self.assertEqual(second["status"], "already-paid")
        self.assertNotIn("licenceKey", second)
        self.assertEqual(self.store.count(), 1)

    def test_failed_order_cannot_be_paid_by_late_webhook(self):
        self.service.handle_webhook(signed(notification(self.checkout["orderId"], status="2")))
        late = self.service.handle_webhook(signed(notification(self.checkout["orderId"], status="1")))
        self.assertEqual(late["status"], "ignored")
        self.assertNotIn("licenceKey", late)
        self.assertEqual(self.store.get(self.checkout["orderId"])["status"], "failed")

    def test_session_id_mismatch_is_rejected(self):
        payload = notification(self.checkout["orderId"])
        payload["sessionId"] = "session-attacker"
        payload["signature"] = compute_signature("site-key", payload)
        with self.assertRaises(PaymentError):
            self.service.handle_webhook(payload)
        order = self.store.get(self.checkout["orderId"])
        self.assertIsNotNone(order)
        self.assertEqual(order["status"], "pending")  # type: ignore[index]

    def test_tampered_amount_is_rejected(self):
        payload = signed(notification(self.checkout["orderId"], amount=1))
        with self.assertRaises(PaymentError):
            self.service.handle_webhook(payload)
        self.assertEqual(self.store.get(self.checkout["orderId"])["status"], "pending")

    def test_bad_signature_is_rejected(self):
        payload = notification(self.checkout["orderId"])
        payload["signature"] = "0" * 64
        with self.assertRaises(PaymentError):
            self.service.handle_webhook(payload)
        self.assertEqual(self.store.get(self.checkout["orderId"])["status"], "pending")

    def test_failed_payment_does_not_issue_licence(self):
        payload = signed(notification(self.checkout["orderId"], status="2"))
        result = self.service.handle_webhook(payload)
        self.assertEqual(result["status"], "failed")
        self.assertNotIn("licenceKey", result)

    def test_unknown_order_is_rejected(self):
        payload = signed(notification("unknown-order"))
        with self.assertRaises(PaymentError):
            self.service.handle_webhook(payload)

    def test_documented_string_payment_statuses_are_accepted(self):
        paid = notification(self.checkout["orderId"], status="Success")
        paid["signature"] = compute_signature("site-key", paid)
        self.assertEqual(self.service.handle_webhook(paid)["status"], "paid")

        other = make_config()
        store = OrderStore(other.db_path)
        self.addCleanup(store.close)
        service = PaymentService(other, FakeClient({"status": "Success", "errors": []}), store)
        checkout = service.checkout("shapekeeper-unlock")
        failed = notification(checkout["orderId"], status="Failed")
        failed["signature"] = compute_signature("site-key", failed)
        self.assertEqual(service.handle_webhook(failed)["status"], "failed")

    def test_unrecognised_status_is_ignored_not_rejected(self):
        payload = notification(self.checkout["orderId"], status="Later")
        payload["signature"] = compute_signature("site-key", payload)
        result = self.service.handle_webhook(payload)
        self.assertEqual(result["status"], "ignored")
        order = self.store.get(self.checkout["orderId"])
        self.assertIsNotNone(order)
        self.assertEqual(order["status"], "pending")  # type: ignore[index]

    def test_api_level_failure_status_is_ignored(self):
        payload = signed(notification(self.checkout["orderId"]))
        payload["status"] = "BadRequest"
        result = self.service.handle_webhook(payload)
        self.assertEqual(result["status"], "ignored")
        order = self.store.get(self.checkout["orderId"])
        self.assertIsNotNone(order)
        self.assertEqual(order["status"], "pending")  # type: ignore[index]

    def test_wrong_currency_is_rejected(self):
        payload = notification(self.checkout["orderId"])
        payload["currencyISOCode"] = "USD"
        payload["signature"] = compute_signature("site-key", payload)
        with self.assertRaises(PaymentError):
            self.service.handle_webhook(payload)


class StatusTests(unittest.TestCase):
    def setUp(self):
        self.cfg = make_config()
        self.store = OrderStore(self.cfg.db_path)
        self.addCleanup(self.store.close)
        self.service = PaymentService(self.cfg, FakeClient({"status": "Success", "errors": []}), self.store)
        self.checkout = self.service.checkout("shapekeeper-unlock")

    def test_pending_status_with_valid_claim(self):
        result = self.service.order_status(self.checkout["orderId"], self.checkout["claimToken"])
        self.assertEqual(result["status"], "pending")
        self.assertNotIn("licenceKey", result)

    def test_paid_status_reveals_licence_with_valid_claim(self):
        self.service.handle_webhook(signed(notification(self.checkout["orderId"])))
        result = self.service.order_status(self.checkout["orderId"], self.checkout["claimToken"])
        self.assertEqual(result["status"], "paid")
        self.assertTrue(result["licenceKey"].startswith("SK-"))

    def test_wrong_claim_token_is_rejected(self):
        with self.assertRaises(PaymentError):
            self.service.order_status(self.checkout["orderId"], "wrong-token")

    def test_polling_does_not_trust_client_status_alone(self):
        # The GET /payments fallback can only confirm; it never issues a key on
        # its own without the signed webhook presiding over the ledger.
        self.service.client.get_payment = lambda session_id: {"paymentStatus": "1", "amount": 1800}
        result = self.service.order_status(self.checkout["orderId"], self.checkout["claimToken"])
        self.assertEqual(result["status"], "pending")


class LicenceTests(unittest.TestCase):
    def test_format(self):
        key = derive_licence_key("secret", "order-1")
        self.assertRegex(key, r"^SK-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$")

    def test_deterministic_per_order(self):
        self.assertEqual(derive_licence_key("secret", "order-1"), derive_licence_key("secret", "order-1"))
        self.assertNotEqual(derive_licence_key("secret", "order-1"), derive_licence_key("secret", "order-2"))

    def test_hash_is_sha256(self):
        key = derive_licence_key("secret", "order-1")
        self.assertEqual(hash_licence(key), hashlib.sha256(key.encode()).hexdigest())


if __name__ == "__main__":
    unittest.main()
