/**
 * Structured logging + alerting for serverless functions
 * Logs JSON to stdout (captured by Vercel) and optionally sends alerts
 */

const LOG_LEVELS = { DEBUG: 0, INFO: 1, WARN: 2, ERROR: 3 };
const currentLevel = LOG_LEVELS[process.env.LOG_LEVEL?.toUpperCase()] ?? LOG_LEVELS.INFO;

function log(level, message, meta = {}) {
    if (LOG_LEVELS[level] < currentLevel) return;

    const entry = {
        timestamp: new Date().toISOString(),
        level,
        message,
        ...meta,
        // Vercel function metadata
        requestId: meta.requestId || process.env.VERCEL_INVOCATION_ID,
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
    const alertUrl = process.env.ALERT_WEBHOOK_URL;
    if (!alertUrl) return;

    try {
        await fetch(alertUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                text: `🚨 ShapeKeeper Alert: ${entry.message}`,
                blocks: [
                    { type: 'section', text: { type: 'mrkdwn', text: `*${entry.message}*` } },
                    {
                        type: 'context',
                        elements: [
                            { type: 'mrkdwn', text: `Level: ${entry.level}` },
                            { type: 'mrkdwn', text: `Region: ${entry.region}` },
                            { type: 'mrkdwn', text: `Request: ${entry.requestId}` },
                            { type: 'mrkdwn', text: `Time: ${entry.timestamp}` },
                        ],
                    },
                    {
                        type: 'section',
                        text: {
                            type: 'mrkdwn',
                            text: `\`\`\`${JSON.stringify(entry, null, 2)}\`\`\``,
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
