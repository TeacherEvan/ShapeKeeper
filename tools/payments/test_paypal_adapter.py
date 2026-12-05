import json
import unittest

from paypal_adapter import (
    AuthorizationResult,
    ConfigError,
    PayPalClient,
    PayPalConfig,
    PayPalError,
)
from pricing import Price

TOKEN = {"access_token": "test-token", "expires_in": 3600}
HEADERS = {
    "PAYPAL-TRANSMISSION-ID": "trans-1",
    "PAYPAL-TRANSMISSION-TIME": "2026-11-28T00:00:00Z",
    "PAYPAL-TRANSMISSION-SIG": "sig-1",
    "PAYPAL-CERT-URL": "https://example.test/cert.pem",
    "PAYPAL-AUTH-ALGO": "SHA256withRSA",
}


def event(**overrides):
    data = {
        "id": "EVENT-1",
        "event_type": "PAYMENT.CAPTURE.COMPLETED",
        "resource": {
            "id": "CAPTURE-1",
            "status": "COMPLETED",
            "amount": {"currency_code": "USD", "value": "1.00"},
            "custom_id": "buyer-1",
        },
    }
    data.update(overrides)
    return data


class FakeTransport:
    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = []

    def post(self, url, *, headers=None, body=None, form=None, basic_auth=None):
        self.calls.append(
            {
                "url": url,
                "headers": headers or {},
                "body": body,
                "form": form,
                "basic_auth": basic_auth,
            }
        )
        status, payload = self.responses.pop(0)
        return status, payload


class TestConfig(unittest.TestCase):
    def test_client_id_is_required(self):
        with self.assertRaises(ConfigError) as ctx:
            PayPalConfig.from_env({})
        self.assertEqual(str(ctx.exception), "PAYPAL_CLIENT_ID is required")

    def test_account_login_pair_is_not_api_credentials(self):
        with self.assertRaises(ConfigError):
            PayPalConfig.from_env({"USERNAME": "user@example.test", "PASSWORD": "secret"})

    def test_mode_defaults_to_sandbox(self):
        cfg = PayPalConfig.from_env(
            {
                "PAYPAL_CLIENT_ID": "cid",
                "PAYPAL_CLIENT_SECRET": "secret",
                "PAYPAL_WEBHOOK_ID": "whid",
            }
        )
        self.assertEqual(cfg.mode, "sandbox")

    def test_live_mode_uses_live_base_url(self):
        cfg = PayPalConfig.from_env(
            {
                "PAYPAL_CLIENT_ID": "cid",
                "PAYPAL_CLIENT_SECRET": "secret",
                "PAYPAL_WEBHOOK_ID": "whid",
                "PAYPAL_MODE": "live",
            }
        )
        self.assertEqual(cfg.api_base, "https://api-m.paypal.com")

    def test_price_defaults_to_one_usd(self):
        cfg = PayPalConfig.from_env(
            {
                "PAYPAL_CLIENT_ID": "cid",
                "PAYPAL_CLIENT_SECRET": "secret",
                "PAYPAL_WEBHOOK_ID": "whid",
            }
        )
        self.assertEqual((cfg.price.amount, cfg.price.currency_code), ("1.00", "USD"))

    def test_price_uses_configured_zar_rate(self):
        cfg = PayPalConfig.from_env(
            {
                "PAYPAL_CLIENT_ID": "cid",
                "PAYPAL_CLIENT_SECRET": "secret",
                "PAYPAL_WEBHOOK_ID": "whid",
                "PAYPAL_CURRENCY": "ZAR",
                "SHAPEKEEPER_FX_ZAR": "18.00",
            }
        )
        self.assertEqual((cfg.price.amount, cfg.price.currency_code), ("18.00", "ZAR"))

    def test_missing_fx_rate_is_config_error(self):
        with self.assertRaises(ConfigError):
            PayPalConfig.from_env(
                {
                    "PAYPAL_CLIENT_ID": "cid",
                    "PAYPAL_CLIENT_SECRET": "secret",
                    "PAYPAL_WEBHOOK_ID": "whid",
                    "PAYPAL_CURRENCY": "ZAR",
                }
            )


class TestOrders(unittest.TestCase):
    def test_create_order_posts_one_usd_and_returns_approve_url(self):
        transport = FakeTransport(
            [
                (200, TOKEN),
                (201, {"id": "ORDER-1", "links": [{"rel": "approve", "href": "https://www.sandbox.paypal.com/checkoutnow?token=ORDER-1"}]}),
            ]
        )
        client = PayPalClient(
            PayPalConfig("cid", "secret", "whid", "sandbox"), transport=transport
        )
        order = client.create_order("buyer-1")
        self.assertEqual(order["id"], "ORDER-1")
        self.assertEqual(order["approve_url"], "https://www.sandbox.paypal.com/checkoutnow?token=ORDER-1")
        body = json.loads(transport.calls[1]["body"])
        unit = body["purchase_units"][0]
        self.assertEqual(unit["amount"], {"currency_code": "USD", "value": "1.00"})
        self.assertEqual(unit["reference_id"], "buyer-1")

    def test_create_order_posts_zar_equivalent_when_configured(self):
        transport = FakeTransport(
            [
                (200, TOKEN),
                (201, {"id": "ORDER-2", "links": [{"rel": "approve", "href": "https://www.sandbox.paypal.com/checkoutnow?token=ORDER-2"}]}),
            ]
        )
        cfg = PayPalConfig.from_env(
            {
                "PAYPAL_CLIENT_ID": "cid",
                "PAYPAL_CLIENT_SECRET": "secret",
                "PAYPAL_WEBHOOK_ID": "whid",
                "PAYPAL_CURRENCY": "ZAR",
                "SHAPEKEEPER_FX_ZAR": "18.00",
            }
        )
        client = PayPalClient(cfg, transport=transport)
        client.create_order("buyer-2")
        body = json.loads(transport.calls[1]["body"])
        self.assertEqual(
            body["purchase_units"][0]["amount"],
            {"currency_code": "ZAR", "value": "18.00"},
        )

    def test_order_failure_raises_paypal_error(self):
        transport = FakeTransport([(200, TOKEN), (400, {"name": "INVALID_REQUEST"})])
        client = PayPalClient(
            PayPalConfig("cid", "secret", "whid", "sandbox"), transport=transport
        )
        with self.assertRaises(PayPalError):
            client.create_order("buyer-1")

    def test_capture_uses_orders_v2_capture_endpoint(self):
        transport = FakeTransport([(200, TOKEN), (200, {"id": "CAPTURE-1"})])
        client = PayPalClient(
            PayPalConfig("cid", "secret", "whid", "sandbox"), transport=transport
        )
        result = client.capture_order("ORDER-1")
        self.assertEqual(result["id"], "CAPTURE-1")
        self.assertTrue(transport.calls[1]["url"].endswith("/v2/checkout/orders/ORDER-1/capture"))


class TestWebhooks(unittest.TestCase):
    def test_verify_event_accepts_success_status(self):
        transport = FakeTransport([(200, TOKEN), (200, {"verification_status": "SUCCESS"})])
        client = PayPalClient(
            PayPalConfig("cid", "secret", "whid", "sandbox"), transport=transport
        )
        payload = json.dumps(event()).encode("utf-8")
        self.assertTrue(client.verify_webhook_event(HEADERS, payload))
        body = json.loads(transport.calls[1]["body"])
        self.assertEqual(body["webhook_id"], "whid")
        self.assertEqual(body["webhook_event"]["id"], "EVENT-1")
        self.assertEqual(body["auth_algo"], "SHA256withRSA")

    def test_verify_event_rejects_failure_status(self):
        transport = FakeTransport([(200, TOKEN), (200, {"verification_status": "FAILURE"})])
        client = PayPalClient(
            PayPalConfig("cid", "secret", "whid", "sandbox"), transport=transport
        )
        self.assertFalse(client.verify_webhook_event(HEADERS, json.dumps(event()).encode()))


class TestAuthorization(unittest.TestCase):
    def test_exact_one_usd_capture_is_authorized(self):
        result = PayPalClient.authorize_capture_event(event(), set())
        self.assertEqual(
            result,
            AuthorizationResult(True, "ok", "EVENT-1", "buyer-1", "CAPTURE-1"),
        )

    def test_exact_zar_equivalent_is_authorized_with_price(self):
        e = event()
        e["resource"]["amount"] = {"currency_code": "ZAR", "value": "18.00"}
        result = PayPalClient.authorize_capture_event(e, set(), Price("18.00", "ZAR"))
        self.assertTrue(result.ok)

    def test_wrong_amount_is_rejected(self):
        e = event()
        e["resource"]["amount"]["value"] = "1.01"
        self.assertEqual(PayPalClient.authorize_capture_event(e, set()).reason, "wrong_amount")

    def test_wrong_currency_is_rejected(self):
        e = event()
        e["resource"]["amount"]["currency_code"] = "ZAR"
        self.assertEqual(PayPalClient.authorize_capture_event(e, set()).reason, "wrong_currency")

    def test_non_completed_status_is_rejected(self):
        e = event()
        e["resource"]["status"] = "PENDING"
        self.assertEqual(PayPalClient.authorize_capture_event(e, set()).reason, "wrong_status")

    def test_duplicate_event_is_rejected(self):
        seen = set()
        PayPalClient.authorize_capture_event(event(), seen)
        result = PayPalClient.authorize_capture_event(event(), seen)
        self.assertEqual(result.reason, "duplicate_event")


if __name__ == "__main__":
    unittest.main()
