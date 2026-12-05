"""PayPal Orders-v2 adapter for ShapeKeeper.

Offline by default: no network call occurs until a client method is invoked.
Credentials are read from environment variables only and are never logged.
"""

from __future__ import annotations

import base64
import json
import os
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from typing import Any, Mapping

from pricing import BASE_USD, Price, price_for

CAPTURE_EVENT = "PAYMENT.CAPTURE.COMPLETED"


class ConfigError(Exception):
    """Required PayPal API configuration is missing or invalid."""


class PayPalError(Exception):
    """A PayPal API call failed."""


@dataclass(frozen=True)
class PayPalConfig:
    client_id: str
    client_secret: str = field(repr=False)
    webhook_id: str
    mode: str = "sandbox"
    price: Price = BASE_USD

    @classmethod
    def from_env(cls, env: Mapping[str, str] | None = None) -> "PayPalConfig":
        env = os.environ if env is None else env
        client_id = str(env.get("PAYPAL_CLIENT_ID", "")).strip()
        client_secret = str(env.get("PAYPAL_CLIENT_SECRET", "")).strip()
        webhook_id = str(env.get("PAYPAL_WEBHOOK_ID", "")).strip()
        if not client_id:
            raise ConfigError("PAYPAL_CLIENT_ID is required")
        if not client_secret:
            raise ConfigError("PAYPAL_CLIENT_SECRET is required")
        if not webhook_id:
            raise ConfigError("PAYPAL_WEBHOOK_ID is required")
        mode = str(env.get("PAYPAL_MODE", "sandbox")).strip().lower() or "sandbox"
        if mode not in ("sandbox", "live"):
            raise ConfigError("PAYPAL_MODE must be sandbox or live")
        currency = str(env.get("PAYPAL_CURRENCY", "USD")).strip().upper() or "USD"
        try:
            price = price_for(currency, env)
        except Exception as exc:
            raise ConfigError(str(exc)) from exc
        return cls(client_id, client_secret, webhook_id, mode, price)

    @property
    def api_base(self) -> str:
        if self.mode == "live":
            return "https://api-m.paypal.com"
        return "https://api-m.sandbox.paypal.com"


@dataclass(frozen=True)
class AuthorizationResult:
    ok: bool
    reason: str
    event_id: str | None = None
    reference_id: str | None = None
    capture_id: str | None = None


class UrllibTransport:
    """Minimal stdlib HTTP transport. Never prints headers or bodies."""

    def post(
        self,
        url: str,
        *,
        headers: Mapping[str, str] | None = None,
        body: str | bytes | None = None,
        form: str | None = None,
        basic_auth: tuple[str, str] | None = None,
    ) -> tuple[int, dict[str, Any]]:
        final_headers = dict(headers or {})
        if basic_auth is not None:
            raw = f"{basic_auth[0]}:{basic_auth[1]}".encode("utf-8")
            final_headers["Authorization"] = "Basic " + base64.b64encode(raw).decode("ascii")
        if form is not None:
            data: bytes = form.encode("utf-8")
            final_headers.setdefault("Content-Type", "application/x-www-form-urlencoded")
        elif isinstance(body, bytes):
            data = body
        elif body is not None:
            data = body.encode("utf-8")
        else:
            data = b""

        if not str(url).startswith("https://"):
            raise PayPalError("PayPal URL must use HTTPS")
        request = urllib.request.Request(url, data=data, headers=final_headers, method="POST")
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                raw = response.read()
                status = response.status
        except urllib.error.HTTPError as exc:
            try:
                raw = exc.read()
                status = exc.code
            finally:
                exc.close()

        if not raw:
            return status, {}
        try:
            payload = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return status, {}
        return status, payload if isinstance(payload, dict) else {}


class PayPalClient:
    def __init__(
        self,
        config: PayPalConfig,
        transport: Any | None = None,
        token: str | None = None,
    ) -> None:
        self.config = config
        self.transport = transport if transport is not None else UrllibTransport()
        self._token = token

    def _fetch_token(self) -> str:
        status, payload = self.transport.post(
            f"{self.config.api_base}/v1/oauth2/token",
            headers={"Accept": "application/json"},
            form="grant_type=client_credentials",
            basic_auth=(self.config.client_id, self.config.client_secret),
        )
        if status != 200 or not payload.get("access_token"):
            raise PayPalError("oauth_failed")
        self._token = str(payload["access_token"])
        return self._token

    def _post_json(self, path: str, body: dict[str, Any]) -> dict[str, Any]:
        token = self._token or self._fetch_token()
        status, payload = self.transport.post(
            f"{self.config.api_base}{path}",
            headers={
                "Authorization": f"Bearer {token}",
                "Content-Type": "application/json",
                "Accept": "application/json",
            },
            body=json.dumps(body, separators=(",", ":")),
        )
        if status < 200 or status >= 300:
            raise PayPalError(f"api_failed_{status}")
        return payload

    def post_json(self, path: str, body: dict[str, Any]) -> Any:
        """Public wrapper for authenticated JSON calls used by sibling adapters."""
        return self._post_json(path, body)

    def create_order(self, reference_id: str) -> dict[str, str]:
        payload = self._post_json(
            "/v2/checkout/orders",
            {
                "intent": "CAPTURE",
                "purchase_units": [
                    {
                        "reference_id": str(reference_id),
                        "amount": {
                            "currency_code": self.config.price.currency_code,
                            "value": self.config.price.amount,
                        },
                    }
                ],
            },
        )
        approve = next(
            (link.get("href") for link in payload.get("links", []) if link.get("rel") == "approve"),
            None,
        )
        if not payload.get("id") or not self._is_safe_approve_url(approve):
            raise PayPalError("incomplete_order_response")
        return {"id": str(payload["id"]), "approve_url": str(approve)}

    @staticmethod
    def _is_safe_approve_url(raw_url: Any) -> bool:
        if not isinstance(raw_url, str) or not raw_url:
            return False
        parsed = urllib.parse.urlparse(raw_url)
        host = (parsed.hostname or "").lower()
        return (
            parsed.scheme == "https"
            and parsed.username is None
            and parsed.password is None
            and (host == "paypal.com" or host.endswith(".paypal.com"))
        )

    def capture_order(self, order_id: str) -> dict[str, Any]:
        safe_id = urllib.parse.quote(str(order_id), safe="")
        return self._post_json(f"/v2/checkout/orders/{safe_id}/capture", {})

    def verify_webhook_event(
        self, headers: Mapping[str, str], raw_body: str | bytes
    ) -> bool:
        upper = {str(k).upper(): str(v) for k, v in headers.items()}
        required = (
            "PAYPAL-AUTH-ALGO",
            "PAYPAL-CERT-URL",
            "PAYPAL-TRANSMISSION-ID",
            "PAYPAL-TRANSMISSION-SIG",
            "PAYPAL-TRANSMISSION-TIME",
        )
        if any(not upper.get(name) for name in required):
            return False
        try:
            text = raw_body.decode("utf-8") if isinstance(raw_body, bytes) else str(raw_body)
            parsed = json.loads(text)
        except (UnicodeDecodeError, json.JSONDecodeError):
            return False
        if not isinstance(parsed, dict):
            return False
        try:
            payload = self._post_json(
                "/v1/notifications/verify-webhook-signature",
                {
                    "auth_algo": upper["PAYPAL-AUTH-ALGO"],
                    "cert_url": upper["PAYPAL-CERT-URL"],
                    "transmission_id": upper["PAYPAL-TRANSMISSION-ID"],
                    "transmission_sig": upper["PAYPAL-TRANSMISSION-SIG"],
                    "transmission_time": upper["PAYPAL-TRANSMISSION-TIME"],
                    "webhook_id": self.config.webhook_id,
                    "webhook_event": parsed,
                },
            )
        except PayPalError:
            return False
        return payload.get("verification_status") == "SUCCESS"

    @staticmethod
    def authorize_capture_event(
        event: Mapping[str, Any],
        seen_ids: set[str],
        price: Price = BASE_USD,
    ) -> AuthorizationResult:
        if event.get("event_type") != CAPTURE_EVENT:
            return AuthorizationResult(False, "wrong_event_type")
        event_id = str(event.get("id") or "")
        if not event_id:
            return AuthorizationResult(False, "missing_event_id")
        if event_id in seen_ids:
            return AuthorizationResult(False, "duplicate_event", event_id)
        resource = event.get("resource") or {}
        if not isinstance(resource, dict):
            return AuthorizationResult(False, "bad_resource", event_id)
        amount = resource.get("amount") or {}
        if not isinstance(amount, dict):
            return AuthorizationResult(False, "bad_amount", event_id)
        if str(amount.get("value")) != price.amount:
            return AuthorizationResult(False, "wrong_amount", event_id)
        if amount.get("currency_code") != price.currency_code:
            return AuthorizationResult(False, "wrong_currency", event_id)
        if resource.get("status") != "COMPLETED":
            return AuthorizationResult(False, "wrong_status", event_id)
        reference = str(resource.get("custom_id") or resource.get("invoice_id") or "")
        if not reference:
            return AuthorizationResult(False, "missing_reference", event_id)
        seen_ids.add(event_id)
        return AuthorizationResult(
            True,
            "ok",
            event_id,
            reference,
            str(resource.get("id") or ""),
        )
