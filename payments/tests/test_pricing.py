"""Tests for the canonical USD 1.00 price anchor and display-only conversion."""

import unittest
from decimal import Decimal

from payments.pricing import BASE_CURRENCY, BASE_PRICE_CENTS, display_price, format_amount
from payments.paypal.config import PayPalConfig


class AnchorTests(unittest.TestCase):
    def test_anchor_is_one_usd_dollar(self):
        self.assertEqual(BASE_CURRENCY, "USD")
        self.assertEqual(BASE_PRICE_CENTS, 100)

    def test_identity_rate_displays_anchor(self):
        price = display_price(Decimal("1"))
        self.assertEqual((price.currency, price.amount_cents), ("USD", 100))

    def test_future_currency_is_display_only(self):
        # 1 USD = 18.50 ZAR, shown as 1850 minor units, settlement unaffected.
        price = display_price(Decimal("18.5"), currency="ZAR")
        self.assertEqual((price.currency, price.amount_cents), ("ZAR", 1850))

    def test_display_rate_rounds_half_up(self):
        price = display_price(Decimal("18.505"), currency="ZAR")
        self.assertEqual(price.amount_cents, 1851)

    def test_zero_decimal_currency_display_is_whole_major_units(self):
        # 1 USD = 150 JPY; stored as 15000 cents, formats as "150" (no decimals).
        price = display_price(Decimal("150"), currency="JPY")
        self.assertEqual((price.currency, price.amount_cents), ("JPY", 15000))
        self.assertEqual(format_amount("JPY", price.amount_cents), "150")

    def test_invalid_rate_fails_closed(self):
        for bad in ("0", "-1", "NaN", "Infinity", "not-a-number"):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                display_price(Decimal(bad) if bad not in ("not-a-number",) else bad, currency="ZAR")

    def test_format_amount_never_emits_float_artifacts(self):
        self.assertEqual(format_amount("USD", 100), "1.00")
        self.assertEqual(format_amount("JPY", 15000), "150")
        with self.assertRaises(ValueError):
            format_amount("JPY", 150)  # 1.5 JPY is not representable


class ConfigPricingTests(unittest.TestCase):
    def base_env(self, **overrides):
        env = {
            "PAYPAL_CLIENT_ID": "x", "PAYPAL_CLIENT_SECRET": "x",
            "PAYPAL_WEBHOOK_ID": "x", "PAYPAL_LICENCE_SECRET": "x",
        }
        env.update(overrides)
        return env

    def test_default_is_one_usd_and_settles_usd(self):
        config = PayPalConfig.from_env(self.base_env())
        self.assertEqual(config.price_cents, 100)
        self.assertEqual(config.currency, "USD")
        self.assertEqual(config.display(), display_price(Decimal("1")))

    def test_display_currency_never_changes_settlement_currency(self):
        env = self.base_env(PAYPAL_DISPLAY_CURRENCY="ZAR", PAYPAL_DISPLAY_RATE="18.5")
        config = PayPalConfig.from_env(env)
        self.assertEqual(config.currency, "USD")
        self.assertEqual(config.display().currency, "ZAR")
        self.assertEqual(config.display().amount_cents, 1850)

    def test_bad_display_rate_rejected_at_config_time(self):
        with self.assertRaises(Exception):
            PayPalConfig.from_env(self.base_env(PAYPAL_DISPLAY_RATE="bogus"))


if __name__ == "__main__":
    unittest.main()
