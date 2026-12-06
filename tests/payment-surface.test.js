// Payment surface contract tests: checkout page CSP-safety, dashboard pay
// shortcut presence, PayPal tip contract alignment, and config activation
// defaults. Run with: npx vitest run tests/payment-surface.test.js
//
// These are deliberate file-level pins, not implementation-coupling theater:
// each one pins a REAL incident (CSP-eval-blocked checkout, dead Lemon
// Squeezy default, unmatched PayPal browser/server contract, paywall toggle
// semantics under the build-time injector).

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (p) => readFileSync(resolve(process.cwd(), p), 'utf8');

describe('checkout.html loads config CSP-safely (P1: inline scripts are eval-blocked)', () => {
    const html = read('checkout.html');

    it('mounts config.js and the checkout logic as external scripts only', () => {
        expect(html).toMatch(/<script src="config\.js"><\/script>/);
        expect(html).toMatch(/<script src="scripts\/checkout\.js" defer><\/script>/);
    });

    it('contains NO inline script blocks (CSP script-src blocks them silently)', () => {
        const htmlNoComments = html.replace(/<!--[\s\S]*?-->/g, '');
        const inline = htmlNoComments.match(/<script(?![^>]*src=)[^>]*>[\s\S]*?<\/script>/g) || [];
        expect(inline).toEqual([]);
    });

    it('never evaluates config via new Function / eval anywhere on the page', () => {
        expect(html).not.toMatch(/new\s+Function\(/);
        expect(html).not.toMatch(/\beval\(/);
    });

    it('checkout logic keeps the Paystack inline load + verify call wired', () => {
        const logic = read('scripts/checkout.js');
        expect(logic).toContain('https://js.paystack.co/v1/inline.js');
        expect(logic).toContain('PAYSTACK_VERIFY_URL');
        expect(logic).toContain('sessionStorage.setItem');
        expect(logic).toContain('handler.openIframe()');
    });

    it('requires a valid buyer email before opening the modal (paystack rejects empty)', () => {
        const logic = read('scripts/checkout.js');
        expect(logic).toContain('EMAIL_RE');
        expect(logic).toContain('buyerEmail');
        expect(logic).toMatch(/email:\s*email/);
    });

    it('never hands Paystack an async callback (inline.js rejects AsyncFunction)', () => {
        const logic = read('scripts/checkout.js');
        expect(logic).not.toMatch(/callback:\s*async/);
        expect(logic).not.toMatch(/onClose:\s*async/);
    });
});

describe("dashboard payment shortcut (above the LET'S GO! button)", () => {
    const index = read('index.html');
    const welcome = read('welcome.js');

    it('has unlock + tip shortcut links on the main menu, above menu-options', () => {
        expect(index).toContain('data-testid="pay-shortcut"');
        expect(index).toContain('data-testid="pay-shortcut-unlock"');
        expect(index).toContain('data-testid="pay-shortcut-tip"');
        const shortcutAt = index.indexOf('data-testid="pay-shortcut"');
        const menuAt = index.indexOf('class="menu-options"');
        expect(shortcutAt).toBeGreaterThan(-1);
        // The shortcut sits in the markup before the LET'S GO! menu options.
        expect(shortcutAt).toBeLessThan(menuAt);
    });

    it('links unlock to the Paystack checkout and tip to donate.html', () => {
        const shortcut = index.slice(
            index.indexOf('id="payShortcut"'),
            index.indexOf('class="menu-options"')
        );
        expect(shortcut).toContain('href="/checkout.html"');
        expect(shortcut).toContain('href="donate.html"');
    });

    it('welcome.js initialises the shortcut and settles licences on boot', () => {
        expect(welcome).toContain("from './src/ui/PayShortcut.js'");
        expect(welcome).toContain('initializePayShortcut');
        expect(welcome).toContain('adoptSessionLicence');
        expect(welcome).toContain('revalidateStoredLicense');
    });

    it('PayShortcut hides the dead unlock link instead of showing a broken buy button', () => {
        const src = read('src/ui/PayShortcut.js');
        expect(src).toContain('unlockLink.hidden = true');
        expect(src).toContain('isPaywallEnabled()');
    });
});

describe('PayPal tip contract (server matches scripts/donation-paypal.js)', () => {
    const createOrder = read('api/paypal/create-order.js');
    const paypalScript = read('scripts/donation-paypal.js');
    const donatePage = read('donate.html');

    it('server returns approve_url the browser reads', () => {
        expect(createOrder).toContain('approve_url: approveLink');
    });

    it('server accepts the browser payload keys (amount_usd, reference_id)', () => {
        expect(createOrder).toContain('amount_usd');
        expect(createOrder).toContain('reference_id');
        // Tips are pinned to the donate page's whitelisted sizes server-side.
        expect(createOrder).toContain('ALLOWED_TIP_AMOUNTS');
    });

    it('return URL carries PayPal success param without {token} placeholder and donate.html captures the order', () => {
        expect(createOrder).toContain('/donate.html?paypal=success');
        expect(createOrder).not.toContain('token={token}');
        expect(paypalScript).toContain('/api/paypal/capture-order');
        expect(paypalScript).toContain("params.get('token')");
    });

    it('donate page loads the paypal donation script and has a status target', () => {
        expect(donatePage).toContain('/scripts/donation-paypal.js');
        expect(donatePage).toContain('id="paypalDonationStatus"');
        expect(donatePage).toContain('amount_usd');
    });

    it('tips never unlock content (description promises it too)', () => {
        expect(createOrder).toContain('Nothing is unlocked by donating');
    });
});

describe('Wise manual tip stays coherent', () => {
    it('donate page keeps the QR asset and the config link in sync fields', () => {
        const config = read('config.js');
        const donate = read('donate.html');
        expect(donate).toContain('/assets/wise-tip-qr.png');
        expect(donate).toContain('wiseDonationLink');
        expect(config).toContain('wise.com/pay/me/');
    });
});

describe('config/paywall activation semantics under the build injector', () => {
    it('committed template keeps paywall OFF by default (key-based derivation)', () => {
        const template = read('config.template.js');
        expect(template).toMatch(
            /window\.PAYWALL_ENABLED\s*=\s*window\.PAYSTACK_PUBLIC_KEY\.length\s*>\s*0/
        );
        // No committed key material in the template — keys arrive via env at build.
        expect(template).not.toMatch(/pk_live_[0-9a-f]{40}/);
    });

    it('PayPal tip endpoint is wired in the template (503 Until creds land)', () => {
        const template = read('config.template.js');
        expect(template).toMatch(
            /window\.PAYPAL_DONATION_ENDPOINT\s*=\s*'\/api\/paypal\/create-order'/
        );
    });

    it('UnlockGate no longer defaults to the excluded Lemon Squeezy rail', () => {
        const gate = read('src/ui/UnlockGate.js');
        expect(gate).not.toContain('api.lemonsqueezy.com');
        expect(gate).toContain("DEFAULT_VALIDATE_URL = '/api/license/validate'");
    });
});

describe('Paystack voluntary tip rail & clickable ShapeKeeper logo', () => {
    it('donate.html loads donation-paystack.js CSP-safely with no inline scripts or forbidden words in Wise', () => {
        const donate = read('donate.html');
        expect(donate).toContain('id="paystackDonationForm"');
        expect(donate).toContain('src="/scripts/donation-paystack.js"');
        const htmlNoComments = donate.replace(/<!--[\s\S]*?-->/g, '');
        const inline = htmlNoComments.match(/<script(?![^>]*src=)[^>]*>[\s\S]*?<\/script>/g) || [];
        expect(inline).toEqual([]);

        const wiseStart = donate.indexOf('id="wiseDonation"');
        const wiseEnd = donate.indexOf('</section>', wiseStart);
        const wiseSection = donate.slice(wiseStart, wiseEnd).toLowerCase();
        for (const forbidden of ['unlock', 'perk', 'bonus', 'priority', 'early access']) {
            expect(wiseSection).not.toContain(forbidden);
        }
    });

    it('scripts/donation-paystack.js uses plain callbacks, SKTIP- refs, kind:tip, and never mints keys', () => {
        const tipScript = read('scripts/donation-paystack.js');
        expect(tipScript).toContain('SKTIP-');
        expect(tipScript).toContain("kind: 'tip'");
        expect(tipScript).not.toMatch(/callback:\s*async/);
        expect(tipScript).not.toMatch(/onClose:\s*async/);
        expect(tipScript).not.toContain('paystack_licence_key');
    });

    it('index.html wraps the brand-plate logo image in brand-plate-link and vercel.json allows Paystack on donate.html', () => {
        const index = read('index.html');
        expect(index).toContain('data-testid="brand-plate-link"');
        expect(index).toContain('id="brandPlateLink"');
        const plateLinkAt = index.indexOf('id="brandPlateLink"');
        const plateImgAt = index.indexOf('class="brand-plate"');
        expect(plateLinkAt).toBeGreaterThan(-1);
        expect(plateLinkAt).toBeLessThan(plateImgAt);

        const vercel = read('vercel.json');
        expect(vercel).toContain('"/donate.html"');
        expect(vercel).toContain('https://checkout.paystack.com');
    });
});
