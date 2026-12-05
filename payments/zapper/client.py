"""Minimal Zapper Hosted Payment Page V3.1 API client.

Uses only the standard library. The transport is injectable so tests never
touch the network; production uses urllib with a bounded timeout.
"""

import json
import urllib.error
import urllib.parse
import urllib.request
import uuid

from .config import ZapperConfig


class ZapperError(RuntimeError):
    """A Zapper API call failed or returned an unusable response."""


def default_transport(method, url, headers, body, timeout):
    if not str(url).startswith("https://"):
        raise ZapperError("Zapper URL must use HTTPS")
    data = json.dumps(body).encode("utf-8") if body is not None else None
    request = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.status, json.loads(response.read().decode("utf-8"))


class ZapperClient:
    def __init__(self, config: ZapperConfig, transport=default_transport):
        self.config = config
        self.transport = transport

    def _headers(self):
        return {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "merchantId": self.config.merchant_id,
            "merchantSiteId": self.config.site_id,
            "x-api-key": self.config.api_key,
        }

    def create_session(self, order_id, amount_cents, notification_url):
        body = {
            "requestId": str(uuid.uuid4()),
            "merchantOrderId": order_id,
            "amount": int(amount_cents),
            "currencyISOCode": "ZAR",
            "notificationUrl": notification_url,
            "returnUrl": self.config.return_url,
            "cancelUrl": self.config.cancel_url,
            "origin": self.config.origin,
            "siteName": "ShapeKeeper",
        }
        try:
            status, response = self.transport(
                "POST",
                f"{self.config.base_url}/sessions",
                self._headers(),
                body,
                self.config.timeout_seconds,
            )
        except urllib.error.HTTPError as exc:
            try:
                raise ZapperError(f"Zapper session request failed with HTTP {exc.code}") from exc
            finally:
                exc.close()
        except (urllib.error.URLError, TimeoutError, ValueError) as exc:
            raise ZapperError(f"Zapper session request failed: {exc}") from exc

        if status < 200 or status >= 300:
            raise ZapperError(f"Zapper session request returned HTTP {status}")
        if str(response.get("status", "")).lower() != "success":
            raise ZapperError(f"Zapper rejected session: {response.get('errors', response)}")
        if not response.get("redirectUrl"):
            raise ZapperError("Zapper session response has no redirectUrl")
        return response

    def get_payment(self, session_id):
        query = urllib.parse.urlencode({"sessionId": session_id})
        try:
            status, response = self.transport(
                "GET",
                f"{self.config.base_url}/payments?{query}",
                self._headers(),
                None,
                self.config.timeout_seconds,
            )
        except urllib.error.HTTPError as exc:
            try:
                raise ZapperError(f"Zapper payment lookup failed with HTTP {exc.code}") from exc
            finally:
                exc.close()
        except (urllib.error.URLError, TimeoutError, ValueError) as exc:
            raise ZapperError(f"Zapper payment lookup failed: {exc}") from exc
        if status < 200 or status >= 300:
            raise ZapperError(f"Zapper payment lookup returned HTTP {status}")
        return response
