"""PayPal rail: configuration, Orders v2 client, signed webhook, idempotent ledger."""

import base64
import unittest
import urllib.parse

from payments.paypal.client import PayPalClient, PayPalError
from payments.paypal.config import PayPalConfig
from payments.paypal.config import REQUIRED as PAYPAL_REQUIRED
from payments.paypal.service import PaymentError, PaymentService
from payments.paypal.signature import verify_webhook_signature
from payments.zapper.licence import derive_licence_key, hash_licence
from payments.zapper.store import OrderStore


def make_config(db_path=":memory:", **overrides):
    values = {
        "client_id": "client-id",
        "client_secret": "client-secret",
        "webhook_id": "webhook-id",
        "return_url": "https://shop.example/return",
        "cancel_url": "https://shop.example/cancel",
        "licence_secret": "test-licence-secret",
        "db_path": db_path,
        "mode": "sandbox",
    }
    values.update(overrides)
    return PayPalConfig(**values)


class FakeTransport:
    """Records every call; returns queued (status, body) pairs."""

    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = []

    def __call__(self, method, url, headers, body, timeout):
        self.calls.append((method, url, headers, body, timeout))
        if not self.responses:
            raise AssertionError(f"unexpected transport call: {method} {url}")
        status, payload = self.responses.pop(0)
        if status >= 400:
            import urllib.error

            raise urllib.error.HTTPError(url, status, "error", {}, None)
        return status, payload


TOKEN = {"access_token": "ACCESS", "token_type": "Bearer", "expires_in": 32400}


def order_response(order_id="ORDER-1"):
    return {
        "id": order_id,
        "status": "CREATED",
        "links": [
            {"href": f"https://www.sandbox.paypal.com/checkoutnow?token={order_id}", "rel": "approve"},
            {"href": "https://api-m.sandbox.paypal.com/v2/checkout/orders", "rel": "self"},
        ],
    }


class ConfigTests(unittest.TestCase):
    def test_from_env_requires_all_four_names(self):
        with self.assertRaises(ValueError) as caught:
            PayPalConfig.from_env({})
        for name in PAYPAL_REQUIRED:
            self.assertIn(name, str(caught.exception))

    def test_live_mode_uses_live_base_url(self):
        env = {name: "x" for name in PAYPAL_REQUIRED}
        env["PAYPAL_MODE"] = "live"
        config = PayPalConfig.from_env(env)
        self.assertEqual(config.base_url, "https://api-m.paypal.com")

    def test_rejects_localhost_prefix_spoof_in_return_url(self):
        with self.assertRaises(ValueError):
            make_config(return_url="http://localhost.evil.example/return")


class ClientTests(unittest.TestCase):
    def test_token_request_uses_basic_auth_and_client_credentials(self):
        transport = FakeTransport([(200, TOKEN)])
        client = PayPalClient(make_config(), transport)
        self.assertEqual(client.access_token(), "ACCESS")
        method, url, headers, body, _ = transport.calls[0]
        self.assertEqual((method, url), ("POST", "https://api-m.sandbox.paypal.com/v1/oauth2/token"))
        expected = base64.b64encode(b"client-id:client-secret").decode()
        self.assertEqual(headers["Authorization"], f"Basic {expected}")
        self.assertEqual(urllib.parse.parse_qs(body), {"grant_type": ["client_credentials"]})

    def test_create_order_posts_usd_v2_with_request_id(self):
        transport = FakeTransport([(200, TOKEN), (201, order_response())])
        client = PayPalClient(make_config(), transport)
        result = client.create_order("order-42", 100)
        self.assertEqual(result["id"], "ORDER-1")
        method, url, headers, body, _ = transport.calls[1]
        self.assertEqual(url, "https://api-m.sandbox.paypal.com/v2/checkout/orders")
        self.assertEqual(headers["Authorization"], "Bearer ACCESS")
        self.assertEqual(len(headers["PayPal-Request-Id"]), 36)
        self.assertEqual(body["intent"], "CAPTURE")
        unit = body["purchase_units"][0]
        self.assertEqual(unit["custom_id"], "order-42")
        # ZAR is not a PayPal settlement currency; USD is the safe default.
        self.assertEqual(unit["amount"], {"currency_code": "USD", "value": "1.00"})

    def test_zar_is_rejected_at_config_time(self):
        with self.assertRaises(ValueError) as caught:
            make_config(currency="ZAR")
        self.assertIn("Unsupported PayPal settlement currency", str(caught.exception))

    def test_approve_url_is_the_approve_link(self):
        transport = FakeTransport([(200, TOKEN), (201, order_response("ORDER-9"))])
        client = PayPalClient(make_config(), transport)
        result = client.create_order("order-42", 100)
        self.assertEqual(result["approveUrl"], "https://www.sandbox.paypal.com/checkoutnow?token=ORDER-9")

    def test_capture_uses_paypal_order_id(self):
        captured = {
            "id": "ORDER-1",
            "status": "COMPLETED",
            "purchase_units": [{"payments": {"captures": [{"id": "CAP-1", "status": "COMPLETED"}]}}],
        }
        transport = FakeTransport([(200, TOKEN), (200, captured)])
        client = PayPalClient(make_config(), transport)
        result = client.capture_order("ORDER-1")
        self.assertEqual(result["capture_id"], "CAP-1")
        method, url, headers, _, _ = transport.calls[1]
        self.assertEqual(url, "https://api-m.sandbox.paypal.com/v2/checkout/orders/ORDER-1/capture")
        self.assertEqual(len(headers["PayPal-Request-Id"]), 36)

    def test_http_error_becomes_paypal_error(self):
        transport = FakeTransport([(500, {})])
        client = PayPalClient(make_config(), transport)
        with self.assertRaises(PayPalError):
            client.access_token()


class SignatureTests(unittest.TestCase):
    HEADERS = {
        "PAYPAL-AUTH-ALGO": "SHA256withRSA",
        "PAYPAL-CERT-URL": "https://api-m.sandbox.paypal.com/cert.pem",
        "PAYPAL-TRANSMISSION-ID": "tx-1",
        "PAYPAL-TRANSMISSION-SIG": "sig-1",
        "PAYPAL-TRANSMISSION-TIME": "2026-11-30T00:00:00Z",
    }

    def test_verification_payload_carries_headers_and_event(self):
        transport = FakeTransport([(200, TOKEN), (200, {"verification_status": "SUCCESS"})])
        client = PayPalClient(make_config(), transport)
        event = {"id": "WH-1", "event_type": "CHECKOUT.ORDER.APPROVED"}
        self.assertTrue(verify_webhook_signature(client, self.HEADERS, event))
        _, url, _, body, _ = transport.calls[1]
        self.assertEqual(url, "https://api-m.sandbox.paypal.com/v1/notifications/verify-webhook-signature")
        self.assertEqual(body["webhook_id"], "webhook-id")
        self.assertEqual(body["webhook_event"], event)
        self.assertEqual(body["transmission_id"], "tx-1")

    def test_failed_verification_is_false(self):
        transport = FakeTransport([(200, TOKEN), (200, {"verification_status": "FAILURE"})])
        client = PayPalClient(make_config(), transport)
        self.assertFalse(verify_webhook_signature(client, self.HEADERS, {"id": "WH-2"}))

    def test_missing_headers_are_false_without_network(self):
        transport = FakeTransport([])
        client = PayPalClient(make_config(), transport)
        self.assertFalse(verify_webhook_signature(client, {}, {"id": "WH-3"}))


WEBHOOK_HEADERS = {
    "PAYPAL-AUTH-ALGO": "SHA256withRSA",
    "PAYPAL-CERT-URL": "https://api-m.sandbox.paypal.com/cert.pem",
    "PAYPAL-TRANSMISSION-ID": "tx-1",
    "PAYPAL-TRANSMISSION-SIG": "sig-1",
    "PAYPAL-TRANSMISSION-TIME": "2026-11-30T00:00:00Z",
}


class StubClient:
    def __init__(self, verified=True):
        self.verified = verified
        self.captures = {}

    def create_order(self, order_id, amount_cents):
        return {"id": f"PAYPAL-{order_id}", "approveUrl": f"https://paypal.example/{order_id}"}

    def capture_order(self, paypal_order_id):
        return self.captures.get(paypal_order_id, {"capture_id": "CAP-1", "status": "COMPLETED"})

    def verify_webhook(self, headers, event):
        return self.verified


def approved_event(paypal_order_id="PAYPAL-x", capture_status="COMPLETED", amount="1.00", currency="USD", extra=None):
    resource = {
        "id": paypal_order_id,
        "status": capture_status,
        "amount": {"currency_code": currency, "value": amount},
    }
    if extra:
        resource.update(extra)
    return {
        "id": "WH-1",
        "event_type": "PAYMENT.CAPTURE.COMPLETED",
        "resource": resource,
    }


class ServiceTests(unittest.TestCase):
    def make_service(self, client=None):
        client = client or StubClient()
        config = make_config()
        store = OrderStore(config.db_path)
        self.addCleanup(store.close)
        return PaymentService(config, client, store), store

    def test_checkout_reserves_order_and_returns_redirect(self):
        service, store = self.make_service()
        result = service.checkout("shapekeeper-unlock")
        self.assertEqual(result["amountCents"], 100)
        self.assertEqual(result["currency"], "USD")
        self.assertEqual(result["displayAmountCents"], 100)
        self.assertEqual(result["displayCurrency"], "USD")
        self.assertEqual(store.count(), 1)

    def test_pending_capture_never_issues_licence(self):
        service, store = self.make_service()
        checkout = service.checkout("shapekeeper-unlock")
        result = service.handle_webhook(
            WEBHOOK_HEADERS,
            approved_event(checkout["paypalOrderId"], capture_status="PENDING"),
        )
        self.assertEqual(result["status"], "ignored")
        self.assertEqual(result["reason"], "capture-pending")
        self.assertEqual(store.get(checkout["orderId"])["status"], "pending")

    def test_order_approval_alone_never_issues_licence(self):
        service, store = self.make_service()
        checkout = service.checkout("shapekeeper-unlock")
        event = {"id": "WH-1", "event_type": "CHECKOUT.ORDER.APPROVED",
                 "resource": {"id": checkout["paypalOrderId"]}}
        result = service.handle_webhook(WEBHOOK_HEADERS, event)
        self.assertEqual(result["status"], "ignored")

    def test_webhook_issues_licence_key(self):
        service, store = self.make_service()
        checkout = service.checkout("shapekeeper-unlock")
        paypal_id = checkout["paypalOrderId"]
        result = service.handle_webhook(WEBHOOK_HEADERS, approved_event(paypal_id))
        self.assertEqual(result["status"], "paid")
        expected = derive_licence_key("test-licence-secret", checkout["orderId"])
        self.assertEqual(result["licenceKey"], expected)
        self.assertEqual(store.get(checkout["orderId"])["licence_hash"], hash_licence(expected))

    def test_replayed_webhook_does_not_reissue_key(self):
        service, store = self.make_service()
        checkout = service.checkout("shapekeeper-unlock")
        event = approved_event(checkout["paypalOrderId"])
        first = service.handle_webhook(WEBHOOK_HEADERS, event)
        second = service.handle_webhook(WEBHOOK_HEADERS, event)
        self.assertEqual(first["status"], "paid")
        self.assertEqual(second["status"], "already-paid")
        self.assertNotIn("licenceKey", second)

    def test_unverified_webhook_is_rejected(self):
        service, _ = self.make_service(StubClient(verified=False))
        with self.assertRaises(PaymentError):
            service.handle_webhook(WEBHOOK_HEADERS, approved_event())

    def test_order_status_requires_claim_token(self):
        service, _ = self.make_service()
        checkout = service.checkout("shapekeeper-unlock")
        with self.assertRaises(PaymentError):
            service.order_status(checkout["orderId"], "wrong-claim")
        self.assertEqual(
            service.order_status(checkout["orderId"], checkout["claimToken"])["status"],
            "pending",
        )

    def test_webhook_rejects_wrong_amount_or_currency(self):
        service, _ = self.make_service()
        checkout = service.checkout("shapekeeper-unlock")
        with self.assertRaises(PaymentError):
            service.handle_webhook(WEBHOOK_HEADERS, approved_event(checkout["paypalOrderId"], amount="0.50"))
        with self.assertRaises(PaymentError):
            service.handle_webhook(WEBHOOK_HEADERS, approved_event(checkout["paypalOrderId"], currency="EUR"))

    def test_webhook_rejects_missing_capture_status(self):
        service, _ = self.make_service()
        checkout = service.checkout("shapekeeper-unlock")
        ev = approved_event(checkout["paypalOrderId"])
        del ev["resource"]["status"]
        result = service.handle_webhook(WEBHOOK_HEADERS, ev)
        self.assertEqual(result["status"], "ignored")
        self.assertEqual(result["reason"], "capture-pending")

    def test_webhook_correlates_via_supplementary_order_id(self):
        service, _ = self.make_service()
        checkout = service.checkout("shapekeeper-unlock")
        ev = approved_event(
            "CAP-999",
            extra={"supplementary_data": {"related_ids": {"order_id": checkout["paypalOrderId"]}}},
        )
        result = service.handle_webhook(WEBHOOK_HEADERS, ev)
        self.assertEqual(result["status"], "paid")

    def test_config_rejects_invalid_mode_and_redacts_secrets(self):
        cfg = make_config()
        self.assertNotIn("secret", repr(cfg))
        self.assertNotIn("test-licence-secret", repr(cfg))
        with self.assertRaises(ValueError):
            PayPalConfig(
                client_id="c",
                client_secret="s",
                webhook_id="w",
                licence_secret="l",
                mode="prod",
            )

    def test_default_transport_preserves_form_encoded_str_body(self):
        from unittest.mock import patch
        from payments.paypal.client import default_transport

        seen = {}

        class FakeResp:
            status = 200

            def read(self):
                return b'{"ok":true}'

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        def fake_urlopen(req, timeout=0):
            seen["data"] = req.data
            return FakeResp()

        with patch("urllib.request.urlopen", fake_urlopen):
            status, body = default_transport("POST", "https://api-m.sandbox.paypal.com/v1/oauth2/token", {}, "grant_type=client_credentials", 5)
        self.assertEqual(status, 200)
        self.assertEqual(body, {"ok": True})
        self.assertEqual(seen["data"], b"grant_type=client_credentials")


if __name__ == "__main__":
    unittest.main()
