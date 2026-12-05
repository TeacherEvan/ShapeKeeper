"""Standard-library HTTP server exposing the Zapper checkout flow.

Routes:
    GET  /health
    POST /api/checkout       {"productId": "shapekeeper-unlock"}
    POST /webhook            Zapper payment notification (signature required)
    GET  /api/order?id=...&claim=...
    GET  /                    hosted checkout page
"""

import json
import os
import threading
import time
import urllib.parse
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from .client import ZapperClient
from .config import ZapperConfig
from .service import PaymentError, PaymentService
from .store import OrderStore

MAX_BODY = 64 * 1024
ROOT = Path(__file__).resolve().parent
CHECKOUT_LIMIT = 5  # sessions per client per window
CHECKOUT_WINDOW_SECONDS = 60


class RateLimiter:
    """Fixed-window limiter for unauthenticated checkout calls."""

    def __init__(self, limit=CHECKOUT_LIMIT, window=CHECKOUT_WINDOW_SECONDS):
        self.limit = limit
        self.window = window
        self._events = {}
        self._lock = threading.Lock()

    def allow(self, key):
        now = time.monotonic()
        with self._lock:
            if len(self._events) > 1024:
                stale = [k for k, q in self._events.items() if not q or now - q[-1] >= self.window]
                for k in stale:
                    del self._events[k]
            events = self._events.setdefault(key, deque())
            while events and now - events[0] >= self.window:
                events.popleft()
            if len(events) >= self.limit:
                return False
            events.append(now)
            return True


class CheckoutServer(ThreadingHTTPServer):
    service: PaymentService
    limiter: RateLimiter
    order_limiter: RateLimiter


class CheckoutHandler(BaseHTTPRequestHandler):
    server_version = "ShapeKeeperZapper/1.0"

    @property
    def service(self) -> PaymentService:
        return self.server.service  # type: ignore[attr-defined]

    def _security_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "no-referrer")

    def _json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self._security_headers()
        self.end_headers()
        self.wfile.write(body)

    def _html(self, status, body):
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; style-src 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'",
        )
        self._security_headers()
        self.end_headers()
        self.wfile.write(body)

    def _js(self, body):
        self.send_response(200)
        self.send_header("Content-Type", "text/javascript; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self._security_headers()
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self):
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0 or length > MAX_BODY:
            raise PaymentError("Invalid request body length")
        payload = json.loads(self.rfile.read(length).decode("utf-8"))
        if not isinstance(payload, dict):
            raise PaymentError("Request body must be an object")
        return payload

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/health":
            return self._json(200, {"status": "ok"})
        if parsed.path == "/":
            return self._html(200, (ROOT / "checkout.html").read_bytes())
        if parsed.path == "/checkout.js":
            return self._js((ROOT / "checkout.js").read_bytes())
        if parsed.path == "/api/order":
            client_ip = self.client_address[0]
            if not self.server.order_limiter.allow(client_ip):  # type: ignore[attr-defined]
                return self._json(429, {"error": "Too many order status attempts"})
            query = urllib.parse.parse_qs(parsed.query)
            try:
                result = self.service.order_status(
                    query.get("id", [""])[0], query.get("claim", [""])[0]
                )
            except PaymentError as exc:
                return self._json(403, {"error": str(exc)})
            return self._json(200, result)
        return self._json(404, {"error": "Not found"})

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        try:
            payload = self._read_json()
            if parsed.path == "/api/checkout":
                client_ip = self.client_address[0]
                if not self.server.limiter.allow(client_ip):  # type: ignore[attr-defined]
                    return self._json(429, {"error": "Too many checkout attempts"})
                return self._json(201, self.service.checkout(str(payload.get("productId", ""))))
            if parsed.path == "/webhook":
                result = self.service.handle_webhook(payload)
                return self._json(200, {k: v for k, v in result.items() if k != "licenceKey"})
        except (PaymentError, ValueError, json.JSONDecodeError) as exc:
            return self._json(400, {"error": str(exc)})
        return self._json(404, {"error": "Not found"})

    def log_request(self, code="-", size="-"):
        # Never pass raw self.requestline (contains ?id=...&claim=...) to BaseHTTPRequestHandler
        # formatting, because Python 3.14 _colorize_request reads self.requestline when
        # _log_request_info is set.
        sanitized_path = self.path.split("?", 1)[0]
        method = getattr(self, "command", "-") or "-"
        self._log_request_info = None
        self.log_message('"%s %s" %s %s', method, sanitized_path, str(code), str(size))

    def log_message(self, format, *args):  # noqa: A002 - base-class signature
        # Never log query strings: claim tokens ride there.
        sanitized_args = tuple(
            arg.split("?", 1)[0] if isinstance(arg, str) and "?" in arg else arg for arg in args
        )
        super().log_message(format, *sanitized_args)


def build_server(config=None, service=None, host="127.0.0.1", port=8001):
    config = config or ZapperConfig.from_env()
    service = service or PaymentService(config, ZapperClient(config), OrderStore(config.db_path))
    server = CheckoutServer((host, port), CheckoutHandler)
    server.service = service
    server.limiter = RateLimiter()
    server.order_limiter = RateLimiter(limit=30, window=CHECKOUT_WINDOW_SECONDS)
    return server


def main():
    config = ZapperConfig.from_env()
    host = os.environ.get("ZAPPER_HOST", "127.0.0.1")
    port = int(os.environ.get("ZAPPER_PORT", "8001"))
    server = build_server(config=config, host=host, port=port)
    print(f"ShapeKeeper Zapper checkout listening on http://{host}:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
        service = getattr(server, "service", None)
        if service:
            service.store.close()


if __name__ == "__main__":
    main()
