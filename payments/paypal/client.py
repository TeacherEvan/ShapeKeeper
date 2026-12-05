"""Minimal PayPal Orders v2 client.

Standard library only. Transport is injectable so tests never touch the network.
No credential value is logged, stored in the repo, or sent anywhere but api-m.paypal.com.
"""

import base64
import json
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

from payments.pricing import format_amount

from .config import PayPalConfig


class PayPalError(RuntimeError):
    """A PayPal API call failed or returned an unusable response."""


def default_transport(method, url, headers, body, timeout):
    if not str(url).startswith("https://"):
        raise PayPalError("PayPal URL must use HTTPS")
    if body is None:
        data = None
    elif isinstance(body, bytes):
        data = body
    elif isinstance(body, str):
        data = body.encode("utf-8")
    else:
        data = json.dumps(body).encode("utf-8")
    request = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.status, json.loads(response.read().decode("utf-8"))


class PayPalClient:
    def __init__(self, config: PayPalConfig, transport=default_transport):
        self.config = config
        self.transport = transport
        self._token = None
        self._token_expires_at = 0.0
        self._token_lock = threading.Lock()

    def _call(self, method, url, headers, body):
        try:
            status, response = self.transport(method, url, headers, body, self.config.timeout_seconds)
        except urllib.error.HTTPError as exc:
            try:
                raise PayPalError(f"PayPal request failed with HTTP {exc.code}") from exc
            finally:
                exc.close()
        except (urllib.error.URLError, TimeoutError, ValueError) as exc:
            raise PayPalError(f"PayPal request failed: {exc}") from exc
        if status < 200 or status >= 300:
            raise PayPalError(f"PayPal request returned HTTP {status}")
        if not isinstance(response, dict):
            raise PayPalError("PayPal response was not a JSON object")
        return response

    def access_token(self):
        # Refresh 300s before expiry (skill: never let a 401 spike at the boundary).
        with self._token_lock:
            if self._token and time.monotonic() < self._token_expires_at:
                return self._token
            basic = base64.b64encode(
                f"{self.config.client_id}:{self.config.client_secret}".encode("utf-8")
            ).decode("ascii")
            body = urllib.parse.urlencode({"grant_type": "client_credentials"})
            response = self._call(
                "POST",
                f"{self.config.base_url}/v1/oauth2/token",
                {
                    "Authorization": f"Basic {basic}",
                    "Content-Type": "application/x-www-form-urlencoded",
                },
                body,
            )
            token = response.get("access_token")
            if not token:
                raise PayPalError("PayPal token response has no access_token")
            expires_in = max(0, int(response.get("expires_in", 0) or 0))
            self._token = token
            self._token_expires_at = time.monotonic() + max(0, expires_in - 300)
            return token

    def _auth_headers(self):
        return {
            "Authorization": f"Bearer {self.access_token()}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        }

    @staticmethod
    def _request_id():
        """UUIDv4 = 36 single-byte chars, under PayPal's 38-char ceiling."""
        return str(uuid.uuid4())

    def create_order(self, order_id, amount_cents):
        if int(amount_cents) <= 0:
            raise PayPalError("Order amount must be positive")
        body = {
            "intent": "CAPTURE",
            "purchase_units": [
                {
                    "reference_id": str(order_id),
                    "custom_id": str(order_id),
                    "description": "ShapeKeeper Levels 20-100 (permanent unlock)",
                    "amount": {
                        "currency_code": self.config.currency,
                        "value": format_amount(self.config.currency, amount_cents),
                    },
                }
            ],
            "application_context": {
                "return_url": self.config.return_url,
                "cancel_url": self.config.cancel_url,
                "user_action": "PAY_NOW",
            },
        }
        headers = self._auth_headers()
        headers["PayPal-Request-Id"] = self._request_id()
        response = self._call(
            "POST",
            f"{self.config.base_url}/v2/checkout/orders",
            headers,
            body,
        )
        order_id_value = response.get("id")
        if not order_id_value:
            raise PayPalError("PayPal order response has no id")
        approve_url = next(
            (link.get("href") for link in response.get("links", []) if link.get("rel") == "approve"),
            None,
        )
        if not approve_url:
            raise PayPalError("PayPal order response has no approve link")
        return {"id": order_id_value, "approveUrl": approve_url, "status": response.get("status")}

    def capture_order(self, paypal_order_id):
        headers = self._auth_headers()
        headers["PayPal-Request-Id"] = self._request_id()
        response = self._call(
            "POST",
            f"{self.config.base_url}/v2/checkout/orders/{urllib.parse.quote(str(paypal_order_id), safe='')}/capture",
            headers,
            {},
        )
        captures = []
        for unit in response.get("purchase_units", []):
            captures.extend(unit.get("payments", {}).get("captures", []))
        capture_id = captures[0].get("id") if captures else None
        return {"id": response.get("id"), "status": response.get("status"), "capture_id": capture_id}

    def verify_webhook(self, headers, event):
        """Ask PayPal to verify the webhook signature. Returns bool.

        Never trusts a local HMAC; PayPal's verification endpoint is the
        authority. Headers are matched case-insensitively.
        """
        lowered = {str(k).lower(): v for k, v in (headers or {}).items()}
        required = (
            "paypal-auth-algo",
            "paypal-cert-url",
            "paypal-transmission-id",
            "paypal-transmission-sig",
            "paypal-transmission-time",
        )
        if any(not lowered.get(name) for name in required):
            return False
        body = {
            "auth_algo": lowered["paypal-auth-algo"],
            "cert_url": lowered["paypal-cert-url"],
            "transmission_id": lowered["paypal-transmission-id"],
            "transmission_sig": lowered["paypal-transmission-sig"],
            "transmission_time": lowered["paypal-transmission-time"],
            "webhook_id": self.config.webhook_id,
            "webhook_event": event,
        }
        response = self._call(
            "POST",
            f"{self.config.base_url}/v1/notifications/verify-webhook-signature",
            self._auth_headers(),
            body,
        )
        return str(response.get("verification_status", "")).upper() == "SUCCESS"
