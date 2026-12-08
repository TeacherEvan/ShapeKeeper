/**
 * Build script: inject environment variables into config.js
 * Runs at Vercel build time (and locally via `npm run build`)
 *
 * Required env vars:
 *   PAYSTACK_PUBLIC_KEY    - pk_live_... or pk_test_... (40 hex chars)
 *   PAYSTACK_AMOUNT_KOBO   - amount in kobo (default: 1800)
 *   PAYWALL_ENABLED        - "true" or "false" (default: auto-detect from key)
 *
 * Optional env vars:
 *   CONVEX_URL             - override Convex deployment URL
 *   PAYPAL_DONATION_ENDPOINT - same-origin PayPal Orders v2 endpoint
 *   WISE_DONATION_URL      - Wise tip link
 *   DONATION_URL           - donation page URL
 */

import { readFileSync, writeFileSync, existsSync } from 'fs';
import { resolve } from 'path';

const CONFIG_PATH = resolve('config.js');
const TEMPLATE_PATH = resolve('config.template.js');

function getEnv(key, fallback = '') {
    return process.env[key] ?? fallback;
}

function boolEnv(key, fallback) {
    const val = getEnv(key);
    if (val === '') return fallback;
    return val === 'true' || val === '1';
}

function jsSingleQuoted(value) {
    return (
        "'" +
        String(value)
            .replace(/\\/g, '\\\\')
            .replace(/'/g, "\\'")
            .replace(/\r/g, '\\r')
            .replace(/\n/g, '\\n') +
        "'"
    );
}

function main() {
    // Read template (or fall back to config.js if template doesn't exist)
    const sourcePath = existsSync(TEMPLATE_PATH) ? TEMPLATE_PATH : CONFIG_PATH;
    let content = readFileSync(sourcePath, 'utf-8');

    // Build-time values from env; when PAYSTACK_PUBLIC_KEY is unset locally,
    // preserve any existing key in config.js so `npm run build` stays idempotent.
    let existingPublicKey = '';
    if (process.env.PAYSTACK_PUBLIC_KEY === undefined && existsSync(CONFIG_PATH)) {
        const currentConfig = readFileSync(CONFIG_PATH, 'utf-8');
        const match = currentConfig.match(/window\.PAYSTACK_PUBLIC_KEY\s*=\s*['"]([^'"]*)['"]/);
        if (match) existingPublicKey = match[1];
    }
    const paystackPublicKey =
        process.env.PAYSTACK_PUBLIC_KEY !== undefined
            ? getEnv('PAYSTACK_PUBLIC_KEY')
            : existingPublicKey;
    const parsedAmount = Number(getEnv('PAYSTACK_AMOUNT_KOBO', '1800'));
    const paystackAmountKobo =
        Number.isFinite(parsedAmount) && parsedAmount > 0 ? Math.floor(parsedAmount) : 1800;
    const paywallEnabled = paystackPublicKey.length > 0; // auto-detect, can be overridden
    const paywallEnabledOverride = getEnv('PAYWALL_ENABLED');
    const paywallEnabledFinal =
        paywallEnabledOverride !== '' ? boolEnv('PAYWALL_ENABLED', paywallEnabled) : paywallEnabled;

    const convexUrl = getEnv('CONVEX_URL', 'https://precise-ladybug-504.convex.cloud');
    // Empty env must NOT wipe the template default for the PayPal endpoint:
    // the tip flow only needs PATH activation (the endpoint itself 503s until
    // PAYPAL_CLIENT_ID/SECRET exist), so an unset env keeps the template value.
    const paypalDonationEndpoint = getEnv('PAYPAL_DONATION_ENDPOINT');
    const paypalDonationFinal = paypalDonationEndpoint || '/api/paypal/create-order';
    const wiseDonationUrl = getEnv('WISE_DONATION_URL', 'https://wise.com/pay/me/ewaldtb');
    const donationUrl = getEnv('DONATION_URL', 'donate.html');

    // Replace hardcoded values with build-time injected values
    // PAYSTACK_PUBLIC_KEY
    content = content.replace(
        /window\.PAYSTACK_PUBLIC_KEY\s*=\s*['"][^'"]*['"]/,
        () => `window.PAYSTACK_PUBLIC_KEY = ${jsSingleQuoted(paystackPublicKey)}`
    );

    // PAYSTACK_AMOUNT_KOBO
    content = content.replace(
        /window\.PAYSTACK_AMOUNT_KOBO\s*=\s*\d+/,
        () => `window.PAYSTACK_AMOUNT_KOBO = ${paystackAmountKobo}`
    );

    // PAYWALL_ENABLED (preserve template expression unless explicitly overridden via env)
    if (paywallEnabledOverride !== '') {
        content = content.replace(
            /window\.PAYWALL_ENABLED\s*=\s*window\.PAYSTACK_PUBLIC_KEY\.length\s*>\s*0/,
            () => `window.PAYWALL_ENABLED = ${paywallEnabledFinal}`
        );
    }

    // CONVEX_URL
    content = content.replace(
        /window\.CONVEX_URL\s*=\s*['"][^'"]*['"]/,
        () => `window.CONVEX_URL = ${jsSingleQuoted(convexUrl)}`
    );

    // LICENSE_VALIDATE_URL (derive from CONVEX_URL or explicit override)
    const explicitLicenseValidateUrl = getEnv('LICENSE_VALIDATE_URL');
    const derivedLicenseValidateUrl =
        explicitLicenseValidateUrl ||
        `${convexUrl.replace(/\.convex\.cloud\/?$/, '.convex.site')}/license/validate`;
    content = content.replace(
        /window\.LICENSE_VALIDATE_URL\s*=\s*['"][^'"]*['"]/,
        () => `window.LICENSE_VALIDATE_URL = ${jsSingleQuoted(derivedLicenseValidateUrl)}`
    );

    // PAYPAL_DONATION_ENDPOINT
    content = content.replace(
        /window\.PAYPAL_DONATION_ENDPOINT\s*=\s*['"][^'"]*['"]/,
        () => `window.PAYPAL_DONATION_ENDPOINT = ${jsSingleQuoted(paypalDonationFinal)}`
    );

    // WISE_DONATION_URL
    content = content.replace(
        /window\.WISE_DONATION_URL\s*=\s*['"][^'"]*['"]/,
        () => `window.WISE_DONATION_URL = ${jsSingleQuoted(wiseDonationUrl)}`
    );

    // DONATION_URL
    content = content.replace(
        /window\.DONATION_URL\s*=\s*['"][^'"]*['"]/,
        () => `window.DONATION_URL = ${jsSingleQuoted(donationUrl)}`
    );

    // UNLOCK_CHECKOUT_URL (preserve template expression unless explicitly overridden via env key)
    if (process.env.PAYSTACK_PUBLIC_KEY !== undefined && paystackPublicKey !== '') {
        content = content.replace(
            /window\.UNLOCK_CHECKOUT_URL\s*=\s*window\.PAYSTACK_PUBLIC_KEY\s*\?\s*['"][^'"]*['"]\s*:\s*['"]['"]/,
            () => `window.UNLOCK_CHECKOUT_URL = '/checkout.html'`
        );
    }

    // Write the processed config.js
    writeFileSync(CONFIG_PATH, content, 'utf-8');

    // Log what was injected (without sensitive values)
    console.log('✅ config.js built with injected values:');
    console.log(`   PAYSTACK_PUBLIC_KEY: ${paystackPublicKey ? '***SET***' : 'NOT SET'}`);
    console.log(`   PAYSTACK_AMOUNT_KOBO: ${paystackAmountKobo}`);
    console.log(`   PAYWALL_ENABLED: ${paywallEnabledFinal}`);
    console.log(`   CONVEX_URL: ${convexUrl}`);
    console.log(`   PAYPAL_DONATION_ENDPOINT: ${paypalDonationFinal ? 'SET' : 'empty'}`);
    console.log(`   WISE_DONATION_URL: ${wiseDonationUrl}`);
    console.log(`   DONATION_URL: ${donationUrl}`);
}

main();
