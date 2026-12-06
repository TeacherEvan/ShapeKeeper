/**
 * ShapeKeeper — Dashboard payment shortcut & logo link
 *
 * Small pay/tip shortcut row on the main menu, sitting on the brand plate
 * just above the "LET'S GO!" button, plus the clickable brand-plate logo link:
 *   - Unlock (R18 Paystack checkout) — only while the paywall is actually
 *     live (PAYWALL_ENABLED + a real checkout URL from the build config)
 *     and the player is not yet entitled.
 *   - Tip the Keeper (donate page: Paystack ZAR tips, PayPal tips, and
 *     the manual Wise QR) — always available, unlocks nothing.
 *   - Clicking the ShapeKeeper logo image (#brandPlateLink) opens Paystack
 *     checkout while unentitled + paywall live, or Paystack Tip the Keeper
 *     once entitled or paywall off.
 *
 * CSP-safe: no inline styles or handlers; CSS lives in styles/unlock.css and
 * styles/cosmic-identity.css.
 */

import { LevelsProgress } from './LevelsProgress.js';
import { getDonationUrl } from './DonationPrompt.js';
import { getCheckoutUrl, getPriceLabel, isPaywallEnabled } from './UnlockGate.js';

export function initializePayShortcut() {
    const root = document.getElementById('payShortcut');
    if (!root) return { initialized: false };

    const unlockLink = document.getElementById('payShortcutUnlock');
    const tipLink = document.getElementById('payShortcutTip');
    const brandPlateLink = document.getElementById('brandPlateLink');

    const tipHref = getDonationUrl() || 'donate.html';
    if (tipLink) {
        tipLink.href = tipHref;
        tipLink.title = 'Tip the Keeper via Paystack, Wise, or PayPal';
        tipLink.hidden = false;
    }

    const checkoutUrl = isPaywallEnabled() && !LevelsProgress.isEntitled() ? getCheckoutUrl() : '';

    if (unlockLink) {
        if (checkoutUrl) {
            unlockLink.href = checkoutUrl;
            const price = getPriceLabel();
            // Compact label: the R18 figure leads, the fine print rides the tooltip.
            unlockLink.textContent = price
                ? `💳 Unlock — ${price.split('—')[0].trim()}`
                : '💳 Unlock all levels';
            unlockLink.title = `Unlock every level: ${price || 'one small payment'}`;
            unlockLink.hidden = false;
        } else {
            // No live checkout or already entitled: hide the unlock link, keep the tip.
            unlockLink.hidden = true;
        }
    }

    if (brandPlateLink) {
        if (checkoutUrl) {
            brandPlateLink.href = checkoutUrl;
            brandPlateLink.title = 'Unlock all levels with Paystack';
            brandPlateLink.setAttribute('aria-label', 'Unlock ShapeKeeper with Paystack');
        } else {
            brandPlateLink.href = tipHref;
            brandPlateLink.title = 'Tip the Keeper via Paystack, Wise, or PayPal';
            brandPlateLink.setAttribute('aria-label', 'Tip the Keeper with Paystack');
        }
    }

    root.hidden = false;
    return {
        initialized: true,
        paywall: isPaywallEnabled(),
        checkoutUrl,
    };
}
