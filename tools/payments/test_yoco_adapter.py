"""Tests for the ShapeKeeper Yoco webhook adapter.

Run: python3 -m unittest discover -s tools/payments -p 'test_*.py' -v
"""
import base64
import hashlib
import hmac
import os
import sys
import time
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from yoco_adapter import (  # noqa: E402
    authorize_payment,
    first_time_seen,
    verify_webhook_signature,
)

SECRET = "whsec_dGVzdC1zZWNyZXQ="


def signed_headers(body, secret=SECRET, event_id="evt_test_1", timestamp=None):
    ts = str(int(time.time()) if timestamp is None else timestamp)
    key = base64.b64decode(secret.split("_", 1)[1])
    signed_content = f"{event_id}.{ts}.{body}"
    sig = base64.b64encode(
        hmac.new(key, signed_content.encode(), hashlib.sha256).digest()
    ).decode()
    return {
        "webhook-id": event_id,
        "webhook-timestamp": ts,
        "webhook-signature": f"v1,{sig}",
    }


class VerifyWebhookSignatureTests(unittest.TestCase):
    def test_valid_signature_is_accepted(self):
        body = '{"id":"evt_test_1","type":"payment.success"}'
        result = verify_webhook_signature(signed_headers(body), body, SECRET)
        self.assertTrue(result.ok, result.reason)

    def test_wrong_signature_is_rejected(self):
        body = '{"id":"evt_test_1","type":"payment.success"}'
        headers = signed_headers(body)
        headers["webhook-signature"] = "v1,bm90LWEtcmVhbC1zaWduYXR1cmU="
        result = verify_webhook_signature(headers, body, SECRET)
        self.assertFalse(result.ok)
        self.assertEqual(result.reason, "bad_signature")

    def test_modified_body_is_rejected(self):
        body = '{"amount":1800}'
        result = verify_webhook_signature(signed_headers(body), '{"amount":1700}', SECRET)
        self.assertFalse(result.ok)
        self.assertEqual(result.reason, "bad_signature")

    def test_stale_timestamp_is_rejected(self):
        body = '{"id":"evt_test_1"}'
        old = int(time.time()) - 301
        result = verify_webhook_signature(signed_headers(body, timestamp=old), body, SECRET)
        self.assertFalse(result.ok)
        self.assertEqual(result.reason, "stale_timestamp")

    def test_invalid_utf8_body_is_rejected(self):
        body = b'{"bad":"\xff\xfe"}'
        result = verify_webhook_signature(signed_headers("{}"), body, SECRET)
        self.assertFalse(result.ok)
        self.assertEqual(result.reason, "bad_body")

    def test_missing_webhook_id_is_rejected(self):
        body = "{}"
        headers = signed_headers(body)
        del headers["webhook-id"]
        result = verify_webhook_signature(headers, body, SECRET)
        self.assertFalse(result.ok)
        self.assertEqual(result.reason, "missing_headers")

    def test_matching_signature_in_second_position_is_accepted(self):
        body = '{"id":"evt_test_1"}'
        headers = signed_headers(body)
        headers["webhook-signature"] = "v1,bm90LXJlYWw= " + headers["webhook-signature"]
        result = verify_webhook_signature(headers, body, SECRET)
        self.assertTrue(result.ok, result.reason)

    def test_rejects_empty_whsec_secret_and_non_ascii_signature(self):
        body = '{"id":"evt_test_1"}'
        headers = signed_headers(body)
        self.assertEqual(verify_webhook_signature(headers, body, "whsec_").reason, "bad_secret")
        headers["webhook-signature"] = "v1,café"
        self.assertFalse(verify_webhook_signature(headers, body, SECRET).ok)


class AuthorizePaymentTests(unittest.TestCase):
    def test_exact_amount_currency_and_success_status_are_required(self):
        self.assertTrue(
            authorize_payment(
                amount_cents=1800,
                currency="ZAR",
                status="success",
                expected_amount_cents=1800,
                expected_currency="ZAR",
            )
        )
        self.assertFalse(
            authorize_payment(1700, "ZAR", "success", 1800, "ZAR")
        )
        self.assertFalse(
            authorize_payment(1800, "USD", "success", 1800, "ZAR")
        )
        self.assertFalse(
            authorize_payment(1800, "ZAR", "pending", 1800, "ZAR")
        )


class IdempotencyTests(unittest.TestCase):
    def test_event_is_only_seen_once(self):
        seen = set()
        self.assertTrue(first_time_seen("evt_1", seen))
        self.assertFalse(first_time_seen("evt_1", seen))
        self.assertTrue(first_time_seen("evt_2", seen))


if __name__ == "__main__":
    unittest.main()
