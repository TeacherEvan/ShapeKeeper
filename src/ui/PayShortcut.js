/**
 * ShapeKeeper — Dashboard payment shortcut
 *
 * Small pay/tip shortcut row on the main menu, sitting on the brand plate
 * just above the "LET'S GO!" button. Two quiet links:
 *   - Unlock (R18 Paystack checkout) — only while the paywall is actually
 *     live (PAYWALL_ENABLED + a real checkout URL from the build config).
 *   - Tip the Keeper (donate page: Paystack-free tip rails — PayPal tips
 *     and the manual Wise QR) — always available, unlocks nothing.
 *
 * CSP-safe: no inline styles or handlers; CSS lives in styles/unlock.css.
 */

import { LevelsProgress } from './LevelsProgress.js';
import { getDonationUrl } from './DonationPrompt.js';
import { getCheckoutUrl, getPriceLabel, isPaywallEnabled } from './UnlockGate.js';

export function initializePayShortcut() {
    const root = document.getElementById('payShortcut');
    if (!root) return { initialized: false };

    const unlockLink = document.getElementById('payShortcutUnlock');
    const tipLink = document.getElementById('payShortcutTip');

    const tipHref = getDonationUrl() || 'donate.html';
    if (tipLink) {
        tipLink.href = tipHref;
        tipLink.hidden = false;
    }

    if (unlockLink) {
        const checkoutUrl =
            isPaywallEnabled() && !LevelsProgress.isEntitled() ? getCheckoutUrl() : '';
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

    root.hidden = false;
    return {
        initialized: true,
        paywall: isPaywallEnabled(),
        checkoutUrl: isPaywallEnabled() && !LevelsProgress.isEntitled() ? getCheckoutUrl() : '',
    };
}
