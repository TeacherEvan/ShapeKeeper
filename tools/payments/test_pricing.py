import os
import unittest

from pricing import BASE_USD, Price, PricingError, price_for


class TestPrice(unittest.TestCase):
    def test_canonical_price_is_one_usd(self):
        self.assertEqual(BASE_USD, Price("1.00", "USD"))

    def test_usd_ignores_missing_rate(self):
        self.assertEqual(price_for("USD", {}), BASE_USD)

    def test_zar_uses_configured_rate(self):
        self.assertEqual(
            price_for("ZAR", {"SHAPEKEEPER_FX_ZAR": "18.00"}),
            Price("18.00", "ZAR"),
        )

    def test_arbitrary_usd_amount_converts_with_rate(self):
        from pricing import price_from_usd

        self.assertEqual(
            price_from_usd("5.00", "ZAR", {"SHAPEKEEPER_FX_ZAR": "18.00"}),
            Price("90.00", "ZAR"),
        )

    def test_usd_amount_uses_two_decimal_minor_units(self):
        from pricing import price_from_usd

        self.assertEqual(price_from_usd("5.005", "USD", {}), Price("5.01", "USD"))

    def test_rate_rounds_to_currency_minor_units(self):
        self.assertEqual(
            price_for("ZAR", {"SHAPEKEEPER_FX_ZAR": "18.005"}),
            Price("18.01", "ZAR"),
        )

    def test_missing_rate_fails_closed(self):
        with self.assertRaises(PricingError) as ctx:
            price_for("ZAR", {})
        self.assertIn("SHAPEKEEPER_FX_ZAR", str(ctx.exception))

    def test_invalid_rate_fails_closed(self):
        with self.assertRaises(PricingError):
            price_for("ZAR", {"SHAPEKEEPER_FX_ZAR": "not-a-number"})

    def test_currency_code_is_normalised(self):
        self.assertEqual(
            price_for("zar", {"SHAPEKEEPER_FX_ZAR": "18.00"}),
            Price("18.00", "ZAR"),
        )


if __name__ == "__main__":
    unittest.main()
