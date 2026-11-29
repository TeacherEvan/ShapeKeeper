"""Env loader: read PayPal names from a file without ever exposing values."""

import unittest

from payments.env import load_env, paypal_names_present


SAMPLE = """
# a comment
PAYPAL_CLIENT_ID=abc
export PAYPAL_CLIENT_SECRET=def
  PAYPAL_WEBHOOK_ID = ghi
OTHER_KEY=value
"""


class EnvLoaderTests(unittest.TestCase):
    def test_loads_names_and_values_ignoring_export_and_spaces(self):
        import io

        parsed = load_env(io.StringIO(SAMPLE))
        self.assertEqual(parsed["PAYPAL_CLIENT_ID"], "abc")
        self.assertEqual(parsed["PAYPAL_CLIENT_SECRET"], "def")
        self.assertEqual(parsed["PAYPAL_WEBHOOK_ID"], "ghi")
        self.assertEqual(parsed["OTHER_KEY"], "value")

    def test_reports_only_which_names_present(self):
        import io

        parsed = load_env(io.StringIO(SAMPLE))
        present = paypal_names_present(parsed)
        self.assertEqual(present["present"], ["PAYPAL_CLIENT_ID", "PAYPAL_CLIENT_SECRET", "PAYPAL_WEBHOOK_ID"])
        self.assertNotIn("PAYPAL_LICENCE_SECRET", present["present"])
        self.assertNotIn("abc", str(present))
        self.assertNotIn("def", str(present))

    def test_missing_file_returns_empty(self):
        self.assertEqual(load_env(None), {})


if __name__ == "__main__":
    unittest.main()
