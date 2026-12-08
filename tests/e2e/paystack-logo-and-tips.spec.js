import { expect, test } from '@playwright/test';

import { gotoApp } from './helpers/bootstrap.js';

const PROGRESS_KEY = 'shapekeeper_levels_progress.v1';

test.describe('Paystack logo link & Tip the Keeper flow', () => {
    test('clicking the ShapeKeeper logo navigates to checkout when unentitled and donate when entitled', async ({
        page,
    }) => {
        const errors = [];
        page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
        page.on('console', (msg) => {
            if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
        });

        await gotoApp(page);
        const plate = page.locator('#mainMenuScreen .brand-plate');
        await expect(plate).toBeVisible();

        // Hit-test the center pixel of the logo to ensure no canvas/overlay intercepts clicks.
        const hitTarget = await page.evaluate(() => {
            const img = document.querySelector('#mainMenuScreen .brand-plate');
            const rect = img.getBoundingClientRect();
            const el = document.elementFromPoint(
                rect.left + rect.width / 2,
                rect.top + rect.height / 2
            );
            return el ? { tag: el.tagName, className: el.className } : null;
        });
        expect(hitTarget).toEqual({ tag: 'IMG', className: 'brand-plate' });

        // Stub Paystack inline script so /checkout.html loads cleanly offline too.
        await page.route('https://js.paystack.co/v1/inline.js', async (route) => {
            await route.fulfill({
                status: 200,
                contentType: 'application/javascript',
                body: 'window.PaystackPop = { setup() { return { openIframe() {} }; } };',
            });
        });

        // Unentitled + paywall enabled -> clicking the logo navigates to /checkout.html.
        await Promise.all([page.waitForURL(/\/checkout\.html$/), plate.click()]);
        await expect(page.locator('#pay')).toBeVisible();
        await expect(page.locator('#pay')).toBeEnabled();

        // Back on home: in-app entitlement update refreshes logo link + hides Unlock WITHOUT reload.
        await page.goto('/');
        await expect(page.getByTestId('pay-shortcut-unlock')).toBeVisible();
        await expect(page.getByTestId('brand-plate-link')).toHaveAttribute(
            'href',
            '/checkout.html'
        );

        await page.evaluate((key) => {
            const current = JSON.parse(localStorage.getItem(key) || '{}');
            current.entitled = true;
            localStorage.setItem(key, JSON.stringify(current));
            window.dispatchEvent(
                new CustomEvent('shapekeeper:entitlementChanged', { detail: { entitled: true } })
            );
        }, PROGRESS_KEY);
        await expect(page.getByTestId('pay-shortcut-unlock')).toBeHidden();
        await expect(page.getByTestId('brand-plate-link')).toHaveAttribute('href', 'donate.html');

        // Reload while entitled -> clicking the logo navigates directly to /donate.html.
        await page.reload();
        await expect(page.locator('#mainMenuScreen .brand-plate')).toBeVisible();
        await Promise.all([
            page.waitForURL(/\/donate\.html$/),
            page.locator('#mainMenuScreen .brand-plate').click(),
        ]);
        await expect(page.locator('#paystackDonationForm')).toBeVisible();

        expect(errors).toEqual([]);
    });

    test('Tip the Keeper Paystack form verifies a tip without unlocking and handles redirect returns', async ({
        page,
    }) => {
        const errors = [];
        page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

        await gotoApp(page);

        // Register AFTER gotoApp so Playwright LIFO route dispatch hits these mocks first.
        let failInlineScript = false;
        await page.route('https://js.paystack.co/v1/inline.js', async (route) => {
            if (failInlineScript) {
                await route.abort('failed');
                return;
            }
            await route.fulfill({
                status: 200,
                contentType: 'application/javascript',
                body: `
                    window.PaystackPop = {
                        setup(opts) {
                            window.__lastPaystackTipOpts = opts;
                            return {
                                openIframe() {
                                    setTimeout(() => opts.callback({ reference: opts.ref }), 20);
                                }
                            };
                        }
                    };
                `,
            });
        });

        await page.route('**/api/paystack/verify', async (route) => {
            const payload = route.request().postDataJSON();
            await route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    ok: true,
                    tip: true,
                    amountKobo: payload.amountKobo || 5000,
                    currency: 'ZAR',
                    unlocked: false,
                }),
            });
        });

        await Promise.all([
            page.waitForURL(/\/donate\.html$/),
            page.getByTestId('pay-shortcut-tip').click(),
        ]);

        const btn = page.locator('#paystackDonationButton');
        await expect(btn).toBeEnabled();
        await page.selectOption('#paystackDonationAmount', '200');
        await expect(btn).toHaveText('Tip R200 with Paystack');
        await page.selectOption('#paystackDonationAmount', '50');
        await expect(btn).toHaveText('Tip R50 with Paystack');

        // Invalid email shows validation guidance without opening Paystack.
        await page.fill('#paystackDonationEmail', 'not-an-email');
        await btn.click();
        await expect(page.locator('#paystackDonationStatus')).toContainText('email');

        // Valid email verifies tip with zero entitlement writes.
        await page.fill('#paystackDonationEmail', 'supporter@example.com');
        await btn.click();

        await expect(page.locator('#paystackDonationStatus')).toContainText('Tip received (R50)');
        const stored = await page.evaluate(
            (key) => ({
                licence: sessionStorage.getItem('paystack_licence_key'),
                levels: localStorage.getItem(key),
            }),
            PROGRESS_KEY
        );
        expect(stored.licence).toBeNull();
        expect(stored.levels).toBeNull();

        // Mobile/3DS redirect return scrubs ?reference=SKTIP-... and preserves status even if inline.js fails.
        failInlineScript = true;
        await page.goto('/donate.html?reference=SKTIP-e2eredirect123');
        await expect(page.locator('#paystackDonationStatus')).toContainText('Tip received (R50)');
        expect(page.url()).toMatch(/\/donate\.html$/);

        expect(errors).toEqual([]);
    });

    test('Tip the Keeper page has zero horizontal overflow on mobile (375x812)', async ({
        page,
    }) => {
        await page.setViewportSize({ width: 375, height: 812 });
        await gotoApp(page);
        await page.route('https://js.paystack.co/v1/inline.js', async (route) => {
            await route.fulfill({
                status: 200,
                contentType: 'application/javascript',
                body: 'window.PaystackPop = { setup() { return { openIframe() {} }; } };',
            });
        });

        await page.goto('/donate.html');
        await expect(page.locator('#paystackDonationForm')).toBeVisible();
        await expect(page.locator('#paystackDonationButton')).toBeEnabled();
        await expect(page.locator('#wiseDonation')).toBeVisible();

        const overflowPx = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth
        );
        expect(overflowPx).toBeLessThanOrEqual(0);
    });
});
