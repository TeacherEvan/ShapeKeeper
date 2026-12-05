"""Regression gates for Zapper V3.1 webhook signature validation.

The fixture signature is computed outside the implementation, from the exact
field order published at zapper.gitbook.io/integrations/web/hosted-payment-page
("Signature Validation" section).
"""

import hashlib
import unittest

from payments.zapper.signature import signature_is_valid, signature_payload


PAYLOAD = {
    "sessionId": "session-1",
    "amount": 1800,
    "currencyISOCode": "ZAR",
    "merchantOrderId": "order-1",
    "paymentReference": "PAY123",
    "paymentStatus": "1",
    "paymentUTCDate": "2026-11-28T02:00:00.000Z",
    "userMessage": "",
}
API_KEY = "test-site-key"
# sha256("test-site-key|session-1|1800|ZAR|order-1|PAY123|1|2026-11-28T02:00:00.000Z|")
EXPECTED = "34d148fa13e36b9a254d1601606bac70da64c3dd13c2df5749d0ab744e91ec47"


class SignaturePayloadTests(unittest.TestCase):
    def test_field_order_matches_zapper_documentation(self):
        self.assertEqual(
            signature_payload(API_KEY, PAYLOAD),
            "test-site-key|session-1|1800|ZAR|order-1|PAY123|1|2026-11-28T02:00:00.000Z|",
        )

    def test_fixture_signature_is_sha256_of_documented_payload(self):
        self.assertEqual(hashlib.sha256(signature_payload(API_KEY, PAYLOAD).encode()).hexdigest(), EXPECTED)


class SignatureValidationTests(unittest.TestCase):
    def test_accepts_documented_signature(self):
        self.assertTrue(signature_is_valid(API_KEY, PAYLOAD, EXPECTED))

    def test_accepts_uppercase_signature(self):
        self.assertTrue(signature_is_valid(API_KEY, PAYLOAD, EXPECTED.upper()))

    def test_rejects_tampered_amount(self):
        tampered = dict(PAYLOAD, amount=1801)
        self.assertFalse(signature_is_valid(API_KEY, tampered, EXPECTED))

    def test_rejects_tampered_order(self):
        tampered = dict(PAYLOAD, merchantOrderId="order-2")
        self.assertFalse(signature_is_valid(API_KEY, tampered, EXPECTED))

    def test_rejects_wrong_key(self):
        self.assertFalse(signature_is_valid("other-key", PAYLOAD, EXPECTED))

    def test_missing_user_message_defaults_to_empty_string(self):
        payload = {key: value for key, value in PAYLOAD.items() if key != "userMessage"}
        self.assertTrue(signature_is_valid(API_KEY, payload, EXPECTED))

    def test_null_user_message_defaults_to_empty_string(self):
        # Zapper's documented JS example uses `userMessage || ""`; a success
        # notification may carry an explicit JSON null.
        payload = dict(PAYLOAD, userMessage=None)
        self.assertTrue(signature_is_valid(API_KEY, payload, EXPECTED))

    def test_null_signed_field_defaults_to_empty_string(self):
        payload = dict(PAYLOAD, paymentUTCDate=None)
        expected = hashlib.sha256(
            signature_payload(API_KEY, dict(PAYLOAD, paymentUTCDate="")).encode()
        ).hexdigest()
        self.assertTrue(signature_is_valid(API_KEY, payload, expected))

    def test_rejects_empty_api_key_and_non_ascii_signature(self):
        self.assertFalse(signature_is_valid("", PAYLOAD, EXPECTED))
        self.assertFalse(signature_is_valid(API_KEY, PAYLOAD, "deadbeefé"))


if __name__ == "__main__":
    unittest.main()
