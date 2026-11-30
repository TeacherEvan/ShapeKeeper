import importlib
import importlib.util
import pathlib
import re
import unittest
from urllib.parse import urlparse

ROOT = pathlib.Path(__file__).resolve().parents[2]
CONFIG = ROOT / "config.js"
DONATE = ROOT / "donate.html"
QR_ASSET = ROOT / "assets" / "wise-tip-qr.png"
WISE_SCRIPT = ROOT / "scripts" / "donation-wise.js"


def configured_wise_url():
    text = CONFIG.read_text(encoding="utf-8")
    match = re.search(r"window\.WISE_DONATION_URL\s*=\s*'([^']*)'", text)
    return match.group(1) if match else None


class WiseTipTests(unittest.TestCase):
    def test_config_defines_wise_donation_url(self):
        url = configured_wise_url()
        assert isinstance(url, str), "config.js must define window.WISE_DONATION_URL"
        self.assertGreater(len(url), 0, "WISE_DONATION_URL must not be empty")

    def test_wise_url_is_https_on_wise_host(self):
        url = configured_wise_url()
        assert isinstance(url, str)
        parsed = urlparse(url)
        self.assertEqual(parsed.scheme, "https")
        self.assertIn(parsed.hostname, {"wise.com", "www.wise.com"})
        self.assertTrue(parsed.path.startswith("/pay/me/"))
        self.assertNotIn("@", url, "no credentials or userinfo in public config")

    def test_donate_page_wires_manual_wise_tip(self):
        html = DONATE.read_text(encoding="utf-8")
        self.assertIn('id="wiseDonation"', html)
        self.assertIn('src="/scripts/donation-wise.js"', html)
        self.assertIn('src="/assets/wise-tip-qr.png"', html)
        self.assertTrue(WISE_SCRIPT.exists(), "donation-wise.js must exist")
        self.assertTrue(QR_ASSET.exists(), "Wise QR asset must exist")

    def test_wise_tip_has_no_unlock_claim(self):
        html = DONATE.read_text(encoding="utf-8")
        section = html.split('id="wiseDonation"', 1)[1]
        section = section.split("</section>", 1)[0]
        lowered = section.lower()
        for forbidden in ("unlock", "perk", "bonus", "priority", "early access"):
            self.assertNotIn(forbidden, lowered)

    @unittest.skipUnless(
        importlib.util.find_spec("zxingcpp") and importlib.util.find_spec("PIL"),
        "QR decoder optional; run generate_wise_qr.py with zxing-cpp to check",
    )
    def test_qr_asset_decodes_to_configured_url(self):
        zxingcpp = importlib.import_module("zxingcpp")
        image_mod = importlib.import_module("PIL.Image")
        decoded = zxingcpp.read_barcodes(image_mod.open(QR_ASSET))
        self.assertTrue(decoded, "Wise QR asset must decode")
        self.assertEqual(decoded[0].text, configured_wise_url())


if __name__ == "__main__":
    unittest.main()
