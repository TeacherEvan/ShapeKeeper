"""Multi-rail router: one product, many payment doors.

The buyer selects a rail; the router delegates to that rail's service. Only
configured rails appear in the choice list, so a dead rail is never offered.
"""

import os

from payments.paypal.config import PayPalConfig


class PaymentError(ValueError):
    """A rail was unknown, unconfigured, or rejected the request."""


class PayPalRail:
    name = "paypal"

    def __init__(self, service):
        self.service = service

    def available(self):
        if not PayPalConfig.configured_names():
            return False
        missing = [n for n in ("PAYPAL_CLIENT_ID", "PAYPAL_CLIENT_SECRET", "PAYPAL_WEBHOOK_ID", "PAYPAL_LICENCE_SECRET") if n not in PayPalConfig.configured_names()]
        return not missing

    def checkout(self, product_id):
        return self.service.checkout(product_id)


class ZapperRail:
    name = "zapper"

    def __init__(self, service):
        self.service = service

    def available(self):
        return all(
            os.environ.get(name)
            for name in (
                "ZAPPER_MERCHANT_ID",
                "ZAPPER_SITE_ID",
                "ZAPPER_API_KEY",
                "ZAPPER_LICENCE_SECRET",
            )
        )

    def checkout(self, product_id):
        return self.service.checkout(product_id)


class PaymentRouter:
    def __init__(self, rails):
        self._rails = {rail.name: rail for rail in rails}

    def available_methods(self):
        return sorted(name for name, rail in self._rails.items() if rail.available())

    def checkout(self, method, product_id):
        rail = self._rails.get(str(method))
        if not rail:
            raise PaymentError(f"Unknown payment method: {method}")
        if not rail.available():
            raise PaymentError(f"Payment method not configured: {method}")
        result = dict(rail.checkout(product_id))
        result["rail"] = rail.name
        return result
