/**
 * Toast notification system for ShapeKeeper
 * @module ui/Toast
 */

/**
 * Show a toast notification message
 * @param {string} message - The message to display
 * @param {string} type - The type of toast: 'info', 'success', 'warning', 'error'
 * @param {number} duration - Duration in milliseconds (default: 4000)
 */
let activeToastShowTimer = null;
let activeToastHideTimer = null;
let activeToastRemoveTimer = null;

/** Immediately clear any visible toast notification and pending timers. */
export function clearToast() {
    if (activeToastShowTimer) {
        clearTimeout(activeToastShowTimer);
        activeToastShowTimer = null;
    }
    if (activeToastHideTimer) {
        clearTimeout(activeToastHideTimer);
        activeToastHideTimer = null;
    }
    if (activeToastRemoveTimer) {
        clearTimeout(activeToastRemoveTimer);
        activeToastRemoveTimer = null;
    }
    if (typeof document !== 'undefined') {
        document.querySelectorAll('.toast-notification').forEach((el) => el.remove());
    }
}

export function showToast(message, type = 'info', duration = 4000) {
    clearToast();

    // Create toast element
    const toast = document.createElement('div');
    toast.className = `toast-notification toast-${type}`;
    toast.setAttribute('role', type === 'error' || type === 'warning' ? 'alert' : 'status');
    toast.setAttribute(
        'aria-live',
        type === 'error' || type === 'warning' ? 'assertive' : 'polite'
    );
    toast.setAttribute('aria-atomic', 'true');

    const messageEl = document.createElement('span');
    messageEl.className = 'toast-message';
    messageEl.textContent = message;

    const closeButton = document.createElement('button');
    closeButton.className = 'toast-close';
    closeButton.type = 'button';
    closeButton.setAttribute('aria-label', 'Dismiss notification');
    closeButton.textContent = '×';

    toast.append(messageEl, closeButton);

    // Add to body
    document.body.appendChild(toast);

    const dismissToast = () => {
        if (activeToastHideTimer) {
            clearTimeout(activeToastHideTimer);
            activeToastHideTimer = null;
        }
        if (activeToastRemoveTimer) {
            clearTimeout(activeToastRemoveTimer);
            activeToastRemoveTimer = null;
        }
        toast.classList.remove('show');
        toast.classList.add('hiding');
        activeToastRemoveTimer = setTimeout(() => {
            activeToastRemoveTimer = null;
            toast.remove();
        }, 300);
    };

    // Trigger animation
    activeToastShowTimer = setTimeout(() => {
        activeToastShowTimer = null;
        toast.classList.add('show');
    }, 10);

    // Close button handler
    closeButton.addEventListener('click', dismissToast);

    // Auto-remove after duration
    activeToastHideTimer = setTimeout(() => {
        activeToastHideTimer = null;
        if (toast.parentNode) {
            dismissToast();
        }
    }, duration);
}
