/**
 * Structured logging + alerting for serverless functions
 * Logs JSON to stdout (captured by Vercel) and optionally sends alerts
 */

const LOG_LEVELS = { DEBUG: 0, INFO: 1, WARN: 2, ERROR: 3 };
const currentLevel = LOG_LEVELS[process.env.LOG_LEVEL?.toUpperCase()] ?? LOG_LEVELS.INFO;

const SENSITIVE_KEY_RE = /secret|token|password|authorization|key$|email|signature|cookie/i;
const PRESERVED_KEYS = new Set([
    'keyHash',
    'hasSignature',
    'signatureLength',
    'signatureMatch',
    'alertType',
]);

function redactMeta(meta, seen = new WeakSet()) {
    if (!meta || typeof meta !== 'object') return {};
    if (seen.has(meta)) return '[Circular]';
    seen.add(meta);
    if (Array.isArray(meta)) {
        return meta.map((item) =>
            item && typeof item === 'object' ? redactMeta(item, seen) : item
        );
    }
    const out = {};
    for (const [k, v] of Object.entries(meta)) {
        if (!PRESERVED_KEYS.has(k) && SENSITIVE_KEY_RE.test(k)) {
            out[k] = '[REDACTED]';
        } else if (v && typeof v === 'object') {
            out[k] = redactMeta(v, seen);
        } else {
            out[k] = v;
        }
    }
    return out;
}

function log(level, message, meta = {}) {
    if (LOG_LEVELS[level] < currentLevel) return;

    const safeMeta = redactMeta(meta);
    const entry = {
        timestamp: new Date().toISOString(),
        level,
        message,
        ...safeMeta,
        // Vercel function metadata
        requestId: safeMeta.requestId || process.env.VERCEL_INVOCATION_ID,
        region: process.env.VERCEL_REGION,
    };

    // JSON to stdout (Vercel captures this)
    console[level === 'DEBUG' ? 'log' : level.toLowerCase()](JSON.stringify(entry));

    // Alert on ERROR/WARN in production
    if ((level === 'ERROR' || level === 'WARN') && process.env.NODE_ENV === 'production') {
        alert(entry);
    }
}

async function alert(entry) {
    // Send to alerting endpoint (webhook, Slack, email, PagerDuty, etc.)
    const rawUrl = process.env.ALERT_WEBHOOK_URL;
    if (!rawUrl) return;

    let alertUrl;
    try {
        const parsed = new URL(rawUrl);
        if (parsed.protocol !== 'https:' || parsed.username !== '' || parsed.password !== '') {
            return;
        }
        alertUrl = parsed.href;
    } catch {
        return;
    }

    const alertPayload = { ...entry };
    delete alertPayload.stack;

    try {
        await fetch(alertUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            redirect: 'error',
            signal: AbortSignal.timeout(3000),
            body: JSON.stringify({
                text: `🚨 ShapeKeeper Alert: ${alertPayload.message}`,
                blocks: [
                    {
                        type: 'section',
                        text: { type: 'mrkdwn', text: `*${alertPayload.message}*` },
                    },
                    {
                        type: 'context',
                        elements: [
                            { type: 'mrkdwn', text: `Level: ${alertPayload.level}` },
                            { type: 'mrkdwn', text: `Region: ${alertPayload.region}` },
                            { type: 'mrkdwn', text: `Request: ${alertPayload.requestId}` },
                            { type: 'mrkdwn', text: `Time: ${alertPayload.timestamp}` },
                        ],
                    },
                    {
                        type: 'section',
                        text: {
                            type: 'mrkdwn',
                            text: `\`\`\`${JSON.stringify(alertPayload, null, 2)}\`\`\``,
                        },
                    },
                ],
            }),
        });
    } catch {
        // Fail silently - alerting must not break the main flow
    }
}

export const logger = {
    debug: (msg, meta) => log('DEBUG', msg, meta),
    info: (msg, meta) => log('INFO', msg, meta),
    warn: (msg, meta) => log('WARN', msg, meta),
    error: (msg, meta) => log('ERROR', msg, meta),
};

// Paystack-specific alert helpers
export function alertSignatureFailure(meta) {
    logger.error('Paystack webhook: Invalid signature', {
        ...meta,
        alertType: 'signature_failure',
    });
}

export function alertRefundedCharge(reference, meta) {
    logger.warn('Paystack webhook: Charge refunded — license revoked', {
        ...meta,
        reference,
        alertType: 'charge_refunded',
    });
}

export function alertUnhandledEvent(event, meta) {
    logger.warn('Paystack webhook: Unhandled event type', {
        ...meta,
        event,
        alertType: 'unhandled_event',
    });
}

export function alertWebhookError(error, meta) {
    logger.error('Paystack webhook: Handler error', {
        ...meta,
        error: error?.message,
        stack: error?.stack,
        alertType: 'handler_error',
    });
}
