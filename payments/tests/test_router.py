"""Router: one product, many rails; the buyer picks the door, we keep one ledger."""

import unittest

from payments.router import PaymentError, PaymentRouter


class StubRail:
    def __init__(self, name, available=True):
        self.name = name
        self._available = available
        self.checkouts = []

    def available(self):
        return self._available

    def checkout(self, product_id):
        self.checkouts.append(product_id)
        return {"orderId": f"{self.name}-order", "redirectUrl": f"https://{self.name}.example/pay"}


class RouterTests(unittest.TestCase):
    def test_lists_only_configured_methods(self):
        router = PaymentRouter([StubRail("paypal"), StubRail("zapper"), StubRail("ozow", False)])
        self.assertEqual(router.available_methods(), ["paypal", "zapper"])

    def test_checkout_routes_to_selected_rail_and_tags_it(self):
        paypal = StubRail("paypal")
        zapper = StubRail("zapper")
        router = PaymentRouter([paypal, zapper])
        result = router.checkout("zapper", "shapekeeper-unlock")
        self.assertEqual(result["rail"], "zapper")
        self.assertEqual(zapper.checkouts, ["shapekeeper-unlock"])
        self.assertEqual(paypal.checkouts, [])

    def test_checkout_rejects_unknown_method(self):
        router = PaymentRouter([StubRail("paypal")])
        with self.assertRaises(PaymentError):
            router.checkout("unknown", "shapekeeper-unlock")

    def test_checkout_rejects_unconfigured_method(self):
        router = PaymentRouter([StubRail("ozow", False)])
        with self.assertRaises(PaymentError):
            router.checkout("ozow", "shapekeeper-unlock")

    def test_no_rails_means_empty_choice_list(self):
        self.assertEqual(PaymentRouter([]).available_methods(), [])


if __name__ == "__main__":
    unittest.main()
