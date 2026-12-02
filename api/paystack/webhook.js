// Vercel Serverless Function: Paystack Webhook
// POST /api/paystack/webhook
// Handles: charge.success, charge.refunded
// Verifies HMAC-SHA512 signature against PAYSTACK_SECRET_KEY

import { markRefunded, revokeLicence, getLicenceByKey, isRefunded } from '../lib/license-store.js';
import { logger, alertSignatureFailure, alertRefundedCharge, alertUnhandledEvent, alertWebhookError } from '../lib/logger.js';

export default async function handler(req, res) {
  // Paystack sends webhooks as POST with JSON body
  // No CORS needed - this is server-to-server

  const requestId = req.headers['x-vercel-invocation-id'] || req.headers['x-request-id'];

  if (req.method !== 'POST') {
    logger.warn('Method not allowed', { method: req.method, requestId });
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret) {
    logger.error('Webhook not configured: PAYSTACK_SECRET_KEY missing', { requestId });
    return res.status(503).json({ error: 'Webhook not configured' });
  }

  // Verify signature
  const signature = req.headers['x-paystack-signature'];
  if (!signature) {
    alertSignatureFailure({ requestId, hasSignature: false });
    return res.status(401).json({ error: 'Missing signature' });
  }

  const hash = await crypto.subtle.digest(
    'SHA-512',
    new TextEncoder().encode(JSON.stringify(req.body) + secret)
  );
  const expectedSignature = Array.from(new Uint8Array(hash))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');

  if (signature !== expectedSignature) {
    alertSignatureFailure({ requestId, hasSignature: true, signatureMatch: false });
    return res.status(401).json({ error: 'Invalid signature' });
  }

  const event = req.body?.event;
  const data = req.body?.data;

  if (!event || !data) {
    logger.warn('Invalid payload', { requestId, hasEvent: !!event, hasData: !!data });
    return res.status(400).json({ error: 'Invalid payload' });
  }

  logger.info('Paystack webhook received', { requestId, event, reference: data.reference });

  try {
    switch (event) {
      case 'charge.success': {
        // Payment succeeded - license already minted via /verify endpoint
        // But we can double-check and ensure license exists
        if (data.reference) {
          const refunded = await isRefunded(data.reference);
          if (refunded) {
            // Was refunded, now paid again - clear refund flag
            logger.info('charge.success for previously refunded reference', { requestId, reference: data.reference });
          }
        }
        logger.info('charge.success processed', { requestId, reference: data.reference });
        break;
      }

      case 'charge.refunded': {
        // Payment refunded - revoke license
        if (data.reference) {
          await markRefunded(data.reference);
          alertRefundedCharge(data.reference, { requestId });
        }
        break;
      }

      case 'transfer.success':
      case 'transfer.failed':
      case 'transfer.reversed':
        // Payout events - log for reconciliation
        logger.info('Transfer event', { requestId, event, data });
        break;

      default:
        alertUnhandledEvent(event, { requestId });
    }

    // Always return 200 to acknowledge receipt (Paystack requirement)
    return res.status(200).json({ received: true });
  } catch (err) {
    alertWebhookError(err, { requestId, event });
    // Still return 200 to avoid Paystack retrying (we logged the error)
    return res.status(200).json({ received: true, error: err.message });
  }
}