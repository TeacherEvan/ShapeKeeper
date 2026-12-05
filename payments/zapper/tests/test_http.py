"""End-to-end HTTP gate: real sockets, fake Zapper gateway, real signatures."""

import json
import threading
import unittest
import urllib.error
import urllib.request

from payments.zapper.config import ZapperConfig
from payments.zapper.signature import compute_signature
from payments.zapper.server import build_server
from payments.zapper.service import PaymentService
from payments.zapper.store import OrderStore


class FakeClient:
    def create_session(self, order_id, amount_cents, notification_url):
        return {
            "status": "Success",
            "sessionId": f"session-{order_id}",
            "redirectUrl": f"https://zapper.example/pay?session={order_id}",
        }

    def get_payment(self, session_id):
        return {"status": "Success", "paymentStatus": "0"}


def request(base, path, body=None, method=None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(
        base + path,
        data=data,
        method=method or ("POST" if body is not None else "GET"),
        headers={"Content-Type": "application/json"} if data else {},
    )
    with urllib.request.urlopen(req, timeout=5) as response:
        return response.status, json.loads(response.read().decode("utf-8"))


class HttpFlowTests(unittest.TestCase):
    def setUp(self):
        self.config = ZapperConfig(
            merchant_id="8712",
            site_id="8727",
            api_key="site-key",
            notification_url="http://127.0.0.1/webhook",
            return_url="http://127.0.0.1/return",
            cancel_url="http://127.0.0.1/cancel",
            origin="https://shape-keeper.vercel.app",
            licence_secret="test-secret",
            db_path=":memory:",
        )
        self.service = PaymentService(self.config, FakeClient(), OrderStore(self.config.db_path))
        self.server = build_server(config=self.config, service=self.service, host="127.0.0.1", port=0)
        self.base = f"http://127.0.0.1:{self.server.server_address[1]}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=5)
        self.service.store.close()

    def test_health(self):
        status, body = request(self.base, "/health")
        self.assertEqual(status, 200)
        self.assertEqual(body, {"status": "ok"})

    def test_checkout_page_script_is_allowed_by_csp(self):
        req = urllib.request.Request(self.base + "/")
        with urllib.request.urlopen(req, timeout=5) as response:
            html = response.read().decode("utf-8")
            csp = response.headers.get("Content-Security-Policy", "")
        self.assertIn('src="/checkout.js"', html)
        self.assertNotIn("<script>", html)
        self.assertIn("script-src 'self'", csp)

        with urllib.request.urlopen(self.base + "/checkout.js", timeout=5) as response:
            script = response.read().decode("utf-8")
            self.assertEqual(response.headers.get_content_type(), "text/javascript")
        self.assertIn("shapekeeper-unlock", script)

    def test_checkout_is_rate_limited(self):
        for _ in range(5):
            status, _ = request(self.base, "/api/checkout", {"productId": "shapekeeper-unlock"})
            self.assertEqual(status, 201)
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            request(self.base, "/api/checkout", {"productId": "shapekeeper-unlock"})
        try:
            self.assertEqual(ctx.exception.code, 429)
        finally:
            ctx.exception.close()

    def test_full_checkout_webhook_licence_flow(self):
        status, checkout = request(self.base, "/api/checkout", {"productId": "shapekeeper-unlock"})
        self.assertEqual(status, 201)
        self.assertIn("zapper.example/pay", checkout["redirectUrl"])

        status, pending = request(
            self.base,
            f"/api/order?id={checkout['orderId']}&claim={checkout['claimToken']}",
        )
        self.assertEqual(status, 200)
        self.assertEqual(pending["status"], "pending")

        notification = {
            "sessionId": checkout["sessionId"],
            "amount": 1800,
            "currencyISOCode": "ZAR",
            "merchantOrderId": checkout["orderId"],
            "paymentReference": "HTTP-PAY-1",
            "paymentStatus": "1",
            "paymentUTCDate": "2026-11-28T02:00:00.000Z",
            "userMessage": "",
        }
        notification["signature"] = compute_signature("site-key", notification)
        status, result = request(self.base, "/webhook", notification)
        self.assertEqual(status, 200)
        self.assertEqual(result["status"], "paid")
        self.assertNotIn("licenceKey", result)

        _, paid = request(
            self.base,
            f"/api/order?id={checkout['orderId']}&claim={checkout['claimToken']}",
        )
        self.assertEqual(paid["status"], "paid")
        self.assertTrue(paid["licenceKey"].startswith("SK-"))

    def test_order_endpoint_sets_security_headers_and_redacts_claim_from_logs(self):
        import io
        import contextlib

        _, checkout = request(self.base, "/api/checkout", {"productId": "shapekeeper-unlock"})
        stderr_buf = io.StringIO()
        with contextlib.redirect_stderr(stderr_buf):
            req = urllib.request.Request(
                self.base + f"/api/order?id={checkout['orderId']}&claim={checkout['claimToken']}"
            )
            with urllib.request.urlopen(req, timeout=5) as response:
                self.assertEqual(response.status, 200)
                self.assertEqual(response.headers.get("X-Content-Type-Options"), "nosniff")
                self.assertEqual(response.headers.get("X-Frame-Options"), "DENY")
                self.assertEqual(response.headers.get("Referrer-Policy"), "no-referrer")
                self.assertEqual(response.headers.get("Cache-Control"), "no-store")
        self.assertNotIn(checkout["claimToken"], stderr_buf.getvalue())

    def test_documented_string_payment_status_pays_over_http(self):
        _, checkout = request(self.base, "/api/checkout", {"productId": "shapekeeper-unlock"})
        notification = {
            "sessionId": checkout["sessionId"],
            "amount": 1800,
            "currencyISOCode": "ZAR",
            "merchantOrderId": checkout["orderId"],
            "paymentReference": "HTTP-PAY-STRING",
            "paymentStatus": "Success",
            "userMessage": None,
            "paymentUTCDate": "2026-11-28T02:00:00.000Z",
        }
        notification["signature"] = compute_signature("site-key", notification)
        status, result = request(self.base, "/webhook", notification)
        self.assertEqual(status, 200)
        self.assertEqual(result["status"], "paid")
        self.assertNotIn("licenceKey", result)

    def test_bad_webhook_signature_returns_400(self):
        _, checkout = request(self.base, "/api/checkout", {"productId": "shapekeeper-unlock"})
        notification = {
            "merchantOrderId": checkout["orderId"],
            "amount": 1800,
            "currencyISOCode": "ZAR",
            "paymentStatus": "1",
            "signature": "deadbeef",
        }
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            request(self.base, "/webhook", notification)
        try:
            self.assertEqual(ctx.exception.code, 400)
        finally:
            ctx.exception.close()


if __name__ == "__main__":
    unittest.main()
