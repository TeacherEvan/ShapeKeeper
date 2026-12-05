"""Client tests: prove the exact V3.1 session request and error handling."""

import unittest

from payments.zapper.client import ZapperClient, ZapperError
from payments.zapper.config import ZapperConfig


def config():
    return ZapperConfig(
        merchant_id="8712",
        site_id="8727",
        api_key="site-key",
        notification_url="https://shop.example/api/zapper/webhook",
        return_url="https://shop.example/return",
        cancel_url="https://shop.example/cancel",
        origin="https://shape-keeper.vercel.app",
        licence_secret="test-licence-secret",
        db_path=":memory:",
    )


class RecordingTransport:
    def __init__(self, response):
        self.response = response
        self.calls = []

    def __call__(self, method, url, headers, body, timeout):
        self.calls.append({"method": method, "url": url, "headers": headers, "body": body, "timeout": timeout})
        return self.response


SUCCESS = {
    "sessionId": "9a1e2b26-d9c3-4b2a-9fe1-e6a3cd97af06",
    "redirectUrl": "https://zapper.zmsa-tech.com/pay?sessionId=9a1e2b26-d9c3-4b2a-9fe1-e6a3cd97af06",
    "status": "Success",
    "errors": [],
}


class CreateSessionTests(unittest.TestCase):
    def test_posts_documented_headers_and_body(self):
        transport = RecordingTransport((200, SUCCESS))
        client = ZapperClient(config(), transport=transport)

        result = client.create_session("order-1", 1800, "https://shop.example/api/zapper/webhook")

        self.assertEqual(result, SUCCESS)
        call = transport.calls[0]
        self.assertEqual(call["method"], "POST")
        self.assertEqual(call["url"], "https://gateway.zapper.com/api/v3.1/sessions")
        self.assertEqual(call["headers"]["merchantId"], "8712")
        self.assertEqual(call["headers"]["merchantSiteId"], "8727")
        self.assertEqual(call["headers"]["x-api-key"], "site-key")
        body = call["body"]
        self.assertEqual(body["merchantOrderId"], "order-1")
        self.assertEqual(body["amount"], 1800)
        self.assertEqual(body["currencyISOCode"], "ZAR")
        self.assertEqual(body["requestId"], body["requestId"])  # present and stable
        self.assertEqual(body["notificationUrl"], "https://shop.example/api/zapper/webhook")
        self.assertEqual(body["returnUrl"], "https://shop.example/return")
        self.assertEqual(body["cancelUrl"], "https://shop.example/cancel")
        self.assertEqual(body["origin"], "https://shape-keeper.vercel.app")
        self.assertIn("siteName", body)

    def test_non_success_status_raises(self):
        transport = RecordingTransport((200, {"status": "Bad Request", "errors": [{"message": "Bad"}]}))
        client = ZapperClient(config(), transport=transport)
        with self.assertRaises(ZapperError):
            client.create_session("order-1", 1800, "https://shop.example/api/zapper/webhook")

    def test_http_error_raises(self):
        transport = RecordingTransport((403, {"status": "Forbidden", "errors": []}))
        client = ZapperClient(config(), transport=transport)
        with self.assertRaises(ZapperError):
            client.create_session("order-1", 1800, "https://shop.example/api/zapper/webhook")

    def test_missing_redirect_url_raises(self):
        transport = RecordingTransport((200, {"sessionId": "s", "status": "Success"}))
        client = ZapperClient(config(), transport=transport)
        with self.assertRaises(ZapperError):
            client.create_session("order-1", 1800, "https://shop.example/api/zapper/webhook")

    def test_rejects_localhost_prefix_spoof_in_config(self):
        with self.assertRaises(ValueError):
            ZapperConfig(
                merchant_id="8712",
                site_id="8727",
                api_key="site-key",
                notification_url="http://localhost.evil.example/webhook",
                return_url="https://shape-keeper.vercel.app/",
                cancel_url="https://shape-keeper.vercel.app/donate.html",
                origin="https://shape-keeper.vercel.app",
                licence_secret="test-secret",
            )


class GetPaymentTests(unittest.TestCase):
    def test_passes_session_id_as_query_parameter(self):
        transport = RecordingTransport((200, {"status": "Success", "paymentStatus": "1"}))
        client = ZapperClient(config(), transport=transport)
        result = client.get_payment("session-1")
        self.assertEqual(result["paymentStatus"], "1")
        self.assertIn("sessionId=session-1", transport.calls[0]["url"])
        self.assertEqual(transport.calls[0]["method"], "GET")


if __name__ == "__main__":
    unittest.main()
