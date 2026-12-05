import json
import sqlite3
import tempfile
import unittest
from pathlib import Path

from paypal_adapter import PayPalClient, PayPalConfig
from paypal_donations import (
    DonationError,
    InMemoryDonationStore,
    SQLiteDonationStore,
    authorize_donation_capture,
    create_donation_order,
)
from pricing import Price

TOKEN = {"access_token": "test-token", "expires_in": 3600}


def config(currency="USD", **env):
    base = {
        "PAYPAL_CLIENT_ID": "cid",
        "PAYPAL_CLIENT_SECRET": "secret",
        "PAYPAL_WEBHOOK_ID": "whid",
        "PAYPAL_CURRENCY": currency,
    }
    base.update(env)
    return PayPalConfig.from_env(base)


def event(**overrides):
    data = {
        "id": "EVENT-1",
        "event_type": "PAYMENT.CAPTURE.COMPLETED",
        "resource": {
            "id": "CAPTURE-1",
            "status": "COMPLETED",
            "amount": {"currency_code": "USD", "value": "5.00"},
            "custom_id": "donor-1",
        },
    }
    data.update(overrides)
    return data


class FakeTransport:
    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = []

    def post(self, url, *, headers=None, body=None, form=None, basic_auth=None):
        self.calls.append({"url": url, "headers": headers or {}, "body": body})
        status, payload = self.responses.pop(0)
        return status, payload


def client(cfg, responses):
    return PayPalClient(cfg, transport=FakeTransport(responses))


class TestCreateDonation(unittest.TestCase):
    def test_below_minimum_is_rejected(self):
        store = InMemoryDonationStore()
        with self.assertRaises(DonationError):
            create_donation_order(client(config(), [(200, TOKEN)]), store, "donor-1", "0.50")

    def test_above_maximum_is_rejected(self):
        store = InMemoryDonationStore()
        with self.assertRaises(DonationError):
            create_donation_order(
                client(config(), [(200, TOKEN)]), store, "donor-1", "1001.00"
            )

    def test_invalid_amount_is_rejected(self):
        store = InMemoryDonationStore()
        with self.assertRaises(DonationError):
            create_donation_order(client(config(), [(200, TOKEN)]), store, "donor-1", "abc")

    def test_usd_donation_posts_order_and_stores_expectation(self):
        store = InMemoryDonationStore()
        transport = FakeTransport(
            [
                (200, TOKEN),
                (201, {"id": "ORDER-1", "links": [{"rel": "approve", "href": "https://www.sandbox.paypal.com/checkoutnow?token=ORDER-1"}]}),
            ]
        )
        result = create_donation_order(
            PayPalClient(config(), transport=transport), store, "donor-1", "5.00"
        )
        body = json.loads(transport.calls[1]["body"])
        unit = body["purchase_units"][0]
        self.assertEqual(unit["amount"], {"currency_code": "USD", "value": "5.00"})
        self.assertEqual(unit["custom_id"], "donor-1")
        self.assertEqual(unit["invoice_id"], "donor-1")
        self.assertIn("no goods or services", unit["description"].lower())
        self.assertEqual(store.get("donor-1"), Price("5.00", "USD"))
        self.assertEqual(result["approve_url"], "https://www.sandbox.paypal.com/checkoutnow?token=ORDER-1")

    def test_zar_donation_uses_configured_rate(self):
        store = InMemoryDonationStore()
        transport = FakeTransport(
            [
                (200, TOKEN),
                (201, {"id": "ORDER-2", "links": [{"rel": "approve", "href": "https://www.sandbox.paypal.com/checkoutnow?token=ORDER-2"}]}),
            ]
        )
        create_donation_order(
            PayPalClient(
                config("ZAR", SHAPEKEEPER_FX_ZAR="18.00"), transport=transport
            ),
            store,
            "donor-2",
            "5.00",
            env={"SHAPEKEEPER_FX_ZAR": "18.00"},
        )
        body = json.loads(transport.calls[1]["body"])
        self.assertEqual(
            body["purchase_units"][0]["amount"],
            {"currency_code": "ZAR", "value": "90.00"},
        )
        self.assertEqual(store.get("donor-2"), Price("90.00", "ZAR"))


class TestAuthorizeDonation(unittest.TestCase):
    def test_exact_donation_is_settled(self):
        store = InMemoryDonationStore()
        store.put("donor-1", Price("5.00", "USD"))
        result = authorize_donation_capture(event(), store)
        self.assertTrue(result.ok)
        self.assertEqual(result.amount, Price("5.00", "USD"))

    def test_wrong_amount_is_rejected(self):
        store = InMemoryDonationStore()
        store.put("donor-1", Price("5.00", "USD"))
        e = event()
        e["resource"]["amount"]["value"] = "6.00"
        self.assertEqual(authorize_donation_capture(e, store).reason, "wrong_amount")

    def test_wrong_currency_is_rejected(self):
        store = InMemoryDonationStore()
        store.put("donor-1", Price("5.00", "USD"))
        e = event()
        e["resource"]["amount"]["currency_code"] = "ZAR"
        self.assertEqual(authorize_donation_capture(e, store).reason, "wrong_currency")

    def test_unknown_reference_is_rejected(self):
        self.assertEqual(
            authorize_donation_capture(event(), InMemoryDonationStore()).reason,
            "unknown_order",
        )

    def test_duplicate_event_is_rejected(self):
        store = InMemoryDonationStore()
        store.put("donor-1", Price("5.00", "USD"))
        authorize_donation_capture(event(), store)
        self.assertEqual(authorize_donation_capture(event(), store).reason, "duplicate_event")


class TestSQLiteStore(unittest.TestCase):
    def test_persists_expectation_and_settlement(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "donations.sqlite"
            store = SQLiteDonationStore(path)
            self.addCleanup(store.close)
            store.put("donor-1", Price("5.00", "USD"))
            self.assertEqual(store.get("donor-1"), Price("5.00", "USD"))
            self.assertTrue(store.mark_settled("donor-1", "EVENT-1"))
            self.assertFalse(store.mark_settled("donor-1", "EVENT-2"))
            self.assertTrue(store.is_event_seen("EVENT-1"))
            reopened = SQLiteDonationStore(path)
            self.addCleanup(reopened.close)
            self.assertEqual(reopened.get("donor-1"), Price("5.00", "USD"))
            self.assertTrue(reopened.is_event_seen("EVENT-1"))


if __name__ == "__main__":
    unittest.main()
