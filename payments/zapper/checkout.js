// ShapeKeeper Zapper checkout page. Served from the same origin as the API.
// The signed webhook, not this script, decides whether an order is paid.

const msg = document.getElementById('msg');
const btn = document.getElementById('pay');

function safeRedirectUrl(rawUrl) {
    if (typeof rawUrl !== 'string' || !rawUrl) return '';
    try {
        const parsed = new URL(rawUrl, window.location.origin);
        if (parsed.protocol !== 'https:' || parsed.username !== '' || parsed.password !== '') {
            return '';
        }
        return parsed.href;
    } catch {
        return '';
    }
}

btn.addEventListener('click', async () => {
    btn.disabled = true;
    msg.textContent = 'Starting checkout…';
    try {
        const res = await fetch('/api/checkout', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ productId: 'shapekeeper-unlock' }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Checkout failed');
        const nextUrl = safeRedirectUrl(data.redirectUrl);
        if (!nextUrl) throw new Error('Invalid checkout redirect URL');
        // The claim token is needed to retrieve the licence after Zapper returns.
        try {
            sessionStorage.setItem(
                'zapperClaim',
                JSON.stringify({ id: data.orderId, claim: data.claimToken })
            );
        } catch {
            // Ignore private-mode storage failures.
        }
        window.location.assign(nextUrl);
    } catch (err) {
        msg.textContent = err.message;
        btn.disabled = false;
    }
});

// On return from Zapper, ask our own server for the order state. The signed
// webhook remains the authority; this endpoint only reads what it recorded.
let claim = null;
try {
    claim = JSON.parse(sessionStorage.getItem('zapperClaim') || 'null');
} catch {
    claim = null;
}
if (claim && new URLSearchParams(location.search).has('zapperReturn')) {
    msg.textContent = 'Checking payment…';
    fetch(`/api/order?id=${encodeURIComponent(claim.id)}&claim=${encodeURIComponent(claim.claim)}`)
        .then((r) => r.json())
        .then((data) => {
            if (data.status === 'paid') {
                msg.textContent = 'Paid. Your licence key: ' + data.licenceKey;
                try {
                    sessionStorage.removeItem('zapperClaim');
                } catch {
                    // Ignore storage cleanup errors.
                }
            } else {
                msg.textContent = 'Payment not confirmed yet. It can take a few seconds.';
            }
        })
        .catch(() => {
            msg.textContent = 'Could not check status yet.';
        });
}
