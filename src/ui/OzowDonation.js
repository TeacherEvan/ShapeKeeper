/**
 * ShapeKeeper - Ozow Instant EFT donation integration.
 *
 * A tip jar, not a paywall. All levels are already open. This module:
 * 1. Fetches available products from Convex
 * 2. Shows a modal with product options
 * 3. Calls Convex to initiate Ozow payment
 * 4. Redirects to Ozow checkout
 *
 * Config: window.CONVEX_URL in config.js for the Convex client.
 * Uses window.ShapeKeeperConvexShared.runMutation for Convex calls.
 */

const MODAL_ID = 'ozowDonationModal';
const PRODUCTS_CONTAINER_ID = 'ozowDonationProducts';
const CLOSE_ID = 'ozowDonationClose';
const WISE_ID = 'wiseDonationOption';
const STORAGE_KEY = 'shapekeeper_ozow_donation.v1';

// Product tier definitions (must match convex/payments.ts)
const PRODUCT_TIERS = [
    {
        id: 'small',
        label: 'Supporter',
        amount: 500,
        description: "R5.00 — A coffee's worth of support",
    },
    {
        id: 'medium',
        label: 'Champion',
        amount: 2000,
        description: 'R20.00 — Keeps the servers humming',
    },
    { id: 'large', label: 'Legend', amount: 5000, description: 'R50.00 — Fuels the next update' },
];

/** Format cents as ZAR currency string */
export function formatZAR(cents) {
    return `R${(cents / 100).toFixed(2)}`;
}

/**
 * Wise tip link. Returns '' (option hidden) when unset, empty or non-http(s).
 * A Wise link is an account link with NO per-payment webhook — a gift cannot be
 * detected, so this must never be presented as a confirmed donation.
 */
export function getWiseDonationUrl() {
    if (typeof window === 'undefined') return '';
    const raw = typeof window.WISE_DONATION_URL === 'string' ? window.WISE_DONATION_URL.trim() : '';
    if (!raw) return '';
    try {
        // Absolute URLs only — no base, so relative or malformed strings throw.
        const parsed = new URL(raw);
        if (!['http:', 'https:'].includes(parsed.protocol)) return '';
        return raw;
    } catch {
        return '';
    }
}

/** Get session ID for rate limiting */
function getSessionId() {
    if (typeof window === 'undefined') return 'unknown';
    let sid = window.sessionStorage?.getItem('shapekeeper_session_id');
    if (!sid) {
        sid = `session_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
        window.sessionStorage?.setItem('shapekeeper_session_id', sid);
    }
    return sid;
}

/** Build the donation modal HTML */
function buildModalHTML() {
    return `
        <div id="${MODAL_ID}" class="ozow-donation-overlay" role="dialog" aria-modal="true" aria-labelledby="ozowDonationTitle" hidden>
            <div class="ozow-donation-card">
                <div class="ozow-donation-heart" aria-hidden="true">❤️</div>
                <h2 id="ozowDonationTitle">Support ShapeKeeper</h2>
                <p class="ozow-donation-body">
                    ShapeKeeper is free — every level is open. If it made you smile,
                    a small donation helps keep it going.
                </p>
                <div id="${PRODUCTS_CONTAINER_ID}" class="ozow-donation-products" role="list" aria-label="Donation options">
                    ${PRODUCT_TIERS.map(
                        (tier) => `
                        <button
                            class="ozow-donation-product"
                            data-product-id="shapekeeper-donation-${tier.id}"
                            data-amount="${tier.amount}"
                            role="listitem"
                        >
                            <span class="ozow-donation-product-label">${tier.label}</span>
                            <span class="ozow-donation-product-amount">${formatZAR(tier.amount)}</span>
                            <span class="ozow-donation-product-desc">${tier.description}</span>
                        </button>
                    `
                    ).join('')}
                </div>
                <div class="ozow-donation-actions">
                    <button
                        id="${CLOSE_ID}"
                        class="ozow-donation-close"
                        type="button"
                        aria-label="Close donation prompt"
                    >
                        🐷 Maybe later
                    </button>
                </div>
                ${
                    getWiseDonationUrl()
                        ? `
                <div class="ozow-donation-other">
                    <span class="ozow-donation-other-label">Other ways to support</span>
                    <button
                        id="${WISE_ID}"
                        class="ozow-donation-wise"
                        type="button"
                        aria-label="Open Wise donation page in a new tab"
                    >
                        <span class="ozow-donation-wise-mark" aria-hidden="true">W</span>
                        <span class="ozow-donation-wise-text">
                            <span class="ozow-donation-wise-title">Send via Wise</span>
                            <span class="ozow-donation-wise-desc">Opens wise.com · we can't detect gifts sent there</span>
                        </span>
                        <span class="ozow-donation-wise-arrow" aria-hidden="true">↗</span>
                    </button>
                </div>`
                        : ''
                }
                <p class="ozow-donation-note">No unlocks, no perks — just a tip jar. Powered by Ozow Instant EFT.</p>
            </div>
        </div>
    `;
}

/** Inject modal into DOM if not present */
function ensureModal() {
    if (typeof document === 'undefined') return null;

    let modal = document.getElementById(MODAL_ID);
    if (!modal) {
        const wrapper = document.createElement('div');
        wrapper.innerHTML = buildModalHTML();
        modal = wrapper.firstElementChild;
        document.body.appendChild(modal);
    }
    return modal;
}

/** Read prompt state from localStorage */
function readState() {
    if (typeof window === 'undefined' || !window.localStorage) {
        return { lastPromptLevel: 0, dismissedUntil: 0 };
    }
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) return { lastPromptLevel: 0, dismissedUntil: 0 };
        const parsed = JSON.parse(raw);
        return {
            lastPromptLevel: Number.isFinite(Number(parsed.lastPromptLevel))
                ? Number(parsed.lastPromptLevel)
                : 0,
            dismissedUntil: Number.isFinite(Number(parsed.dismissedUntil))
                ? Number(parsed.dismissedUntil)
                : 0,
        };
    } catch {
        return { lastPromptLevel: 0, dismissedUntil: 0 };
    }
}

/** Write prompt state to localStorage */
function writeState(state) {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
        // Ignore localStorage errors
    }
}

/** Check if donation prompt should be shown */
export function shouldShowOzowDonationPrompt(level, { force = false } = {}) {
    // A paid edition must never also ask for tips
    if (typeof window !== 'undefined' && window.PAYWALL_ENABLED === true) return false;
    if (force) return true;

    const lvl = Number(level);
    if (!Number.isFinite(lvl) || lvl < 1) return false;
    // Show every 5 levels
    if (lvl % 5 !== 0) return false;

    const state = readState();
    // Don't show if user dismissed for this level
    if (state.lastPromptLevel === lvl) return false;
    // Don't show if user dismissed for a period (1 week)
    if (state.dismissedUntil > Date.now()) return false;

    return true;
}

/** Mark prompt as shown for this level */
function markPromptShown(level) {
    writeState({ ...readState(), lastPromptLevel: Number(level) || 0 });
}

/** Dismiss prompt for a week */
function dismissForWeek() {
    writeState({ ...readState(), dismissedUntil: Date.now() + 7 * 24 * 60 * 60 * 1000 });
}

/** Call Convex mutation to initiate Ozow payment */
async function initiateOzowPayment(productId, sessionId, returnUrl) {
    const shared = window.ShapeKeeperConvexShared;
    if (!shared?.runMutation) {
        throw new Error('Convex not initialized');
    }

    const result = await shared.runMutation(
        'payments:initiateOzowPayment',
        {
            productId,
            sessionId,
            returnUrl,
        },
        'initiateOzowPayment'
    );

    return result;
}

/** Check Ozow payment status via Convex */
async function checkPaymentStatus(payId) {
    const shared = window.ShapeKeeperConvexShared;
    if (!shared?.runMutation) {
        return { ok: false, error: 'Convex not initialized' };
    }

    try {
        const result = await shared.runMutation(
            'payments:checkOzowPaymentStatus',
            { payId },
            'checkOzowPaymentStatus'
        );
        return result;
    } catch (error) {
        return { ok: false, error: error.message };
    }
}

/** Show the Ozow donation modal and handle selection */
export function maybeShowOzowDonationPrompt({ level, soundManager = null, force = false } = {}) {
    return new Promise((resolve) => {
        if (typeof document === 'undefined') {
            resolve('skipped');
            return;
        }

        const modal = ensureModal();
        if (!modal || !shouldShowOzowDonationPrompt(level, { force })) {
            resolve('skipped');
            return;
        }

        // Prevent stacking
        if (!modal.hidden) {
            resolve('skipped');
            return;
        }

        markPromptShown(level);
        const previousFocus = document.activeElement;
        let settled = false;

        const productsContainer = document.getElementById(PRODUCTS_CONTAINER_ID);
        const closeBtn = document.getElementById(CLOSE_ID);
        const wiseBtn = document.getElementById(WISE_ID);

        const finish = (result) => {
            if (settled) return;
            settled = true;
            modal.hidden = true;
            document.removeEventListener('keydown', onKeydown, true);
            sureRemoveListeners();
            if (previousFocus && typeof previousFocus.focus === 'function') {
                previousFocus.focus();
            }
            resolve(result);
        };

        const onProductClick = async (event) => {
            const productBtn = event.target.closest('.ozow-donation-product');
            if (!productBtn) return;

            const productId = productBtn.dataset.productId;
            if (!productId) return;

            // Disable all buttons during request
            const allBtns = productsContainer.querySelectorAll('.ozow-donation-product');
            allBtns.forEach((btn) => {
                btn.disabled = true;
                btn.style.opacity = '0.6';
            });
            closeBtn.disabled = true;

            const sessionId = getSessionId();
            const returnUrl = `${window.location.origin}${window.location.pathname}?donation=success&payId=`;

            try {
                const result = await initiateOzowPayment(productId, sessionId, returnUrl);

                if (result.ok && result.redirectUrl) {
                    finish('donated');
                    // Redirect to Ozow
                    window.location.href = result.redirectUrl;
                } else {
                    throw new Error(result.error || 'Payment initiation failed');
                }
            } catch (error) {
                console.error('Ozow donation error:', error);
                // Re-enable buttons on error
                allBtns.forEach((btn) => {
                    btn.disabled = false;
                    btn.style.opacity = '1';
                });
                closeBtn.disabled = false;
                // Show error toast if available
                if (window.toast) {
                    window.toast('Could not start donation. Please try again.', 'error');
                }
            }
        };

        const onClose = () => {
            dismissForWeek();
            finish('dismissed');
        };

        // Wise is an external link, NOT a confirmed payment. It opens in a new
        // tab with noopener/noreferrer and resolves a distinct result so no
        // caller can mistake an opened link for a received donation.
        const onWiseClick = () => {
            const url = getWiseDonationUrl();
            if (!url) return;
            const opened = window.open(url, '_blank', 'noopener,noreferrer');
            // Some browsers return null even on success; do not gate on it.
            void opened;
            finish('opened-wise');
        };

        function sureRemoveListeners() {
            wiseBtn?.removeEventListener('click', onWiseClick);
        }

        const onKeydown = (event) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                onClose();
                return;
            }
            if (event.key !== 'Tab') return;
            const focusables = [
                ...productsContainer.querySelectorAll('.ozow-donation-product'),
                ...(wiseBtn ? [wiseBtn] : []),
                closeBtn,
            ];
            const first = focusables[0];
            const last = focusables[focusables.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        };

        productsContainer.addEventListener('click', onProductClick);
        closeBtn.addEventListener('click', onClose);
        wiseBtn?.addEventListener('click', onWiseClick);
        document.addEventListener('keydown', onKeydown, true);

        modal.hidden = false;
        soundManager?.ensureAudioContext?.();
        soundManager?.playDonationChime?.();

        // Focus first product button
        const firstProduct = productsContainer.querySelector('.ozow-donation-product');
        if (firstProduct) {
            const focusFirst = () => firstProduct.focus();
            if (typeof window.requestAnimationFrame === 'function') {
                window.requestAnimationFrame(focusFirst);
            } else {
                setTimeout(focusFirst, 0);
            }
        }
    });
}

/** Handle Ozow return URL (call on page load) */
export function handleOzowReturn() {
    if (typeof window === 'undefined') return;

    const params = new URLSearchParams(window.location.search);
    const donationStatus = params.get('donation');
    const payId = params.get('payId');

    if (donationStatus === 'success' && payId) {
        // Check payment status via Convex
        checkPaymentStatus(payId).then((result) => {
            if (result.ok) {
                showThankYouToast(result);
            }
        });
    }
}

/** Show thank you toast based on payment status */
function showThankYouToast(result) {
    const messages = {
        completed: 'Thank you! Your donation was received. ❤️',
        pending: 'Thanks for supporting us! Payment is being processed.',
        failed: 'Payment was not completed. No charge was made.',
        cancelled: 'Payment was cancelled. No charge was made.',
    };

    const message = messages[result.status] || 'Thank you for your support! ❤️';

    if (window.toast) {
        window.toast(message, result.status === 'completed' ? 'success' : 'info');
    } else {
        // Fallback: simple alert
        console.log('Donation result:', message);
    }

    // Clean up URL
    const url = new URL(window.location.href);
    url.searchParams.delete('donation');
    url.searchParams.delete('payId');
    window.history.replaceState({}, '', url);
}
