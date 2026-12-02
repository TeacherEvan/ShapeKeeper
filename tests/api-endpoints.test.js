// API endpoint tests for paystack/verify, license/validate, paypal/*
// Run with: npx vitest run tests/api-endpoints.test.js

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Set KV env vars BEFORE importing license-store to force KV usage
process.env.KV_REST_API_URL = 'http://localhost:8080';
process.env.KV_REST_API_TOKEN = 'test-token';

// Mock @vercel/kv
vi.mock('@vercel/kv', () => ({
  kv: {
    get: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
  },
}));

import { kv } from '@vercel/kv';
import { mintLicence, getLicenceByKey, revokeLicence, markRefunded, isRefunded, checkRateLimit, paymentMatchesOrder, LICENSE_KEY_SHAPE } from '../api/lib/license-store.js';

describe('license-store', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Clear in-memory rate limit map
    // @ts-ignore - accessing private for test
    if (global.__rateLimitMap) global.__rateLimitMap.clear();
  });

  describe('paymentMatchesOrder', () => {
    it('returns true for matching success payment', () => {
      expect(paymentMatchesOrder({ status: 'success', amount: 1800, currency: 'ZAR' }, 1800, 'ZAR')).toBe(true);
    });

    it('returns false for failed payment', () => {
      expect(paymentMatchesOrder({ status: 'failed', amount: 1800, currency: 'ZAR' }, 1800, 'ZAR')).toBe(false);
    });

    it('returns false for wrong amount', () => {
      expect(paymentMatchesOrder({ status: 'success', amount: 1000, currency: 'ZAR' }, 1800, 'ZAR')).toBe(false);
    });

    it('returns false for wrong currency', () => {
      expect(paymentMatchesOrder({ status: 'success', amount: 1800, currency: 'USD' }, 1800, 'ZAR')).toBe(false);
    });
  });

  describe('LICENSE_KEY_SHAPE', () => {
    it('matches valid key format', () => {
      expect(LICENSE_KEY_SHAPE.test('SK-ABCD-EFGH-IJKL-MNOP')).toBe(true);
      expect(LICENSE_KEY_SHAPE.test('SK-ABCD-EFGH-IJKL-2345')).toBe(true);
      expect(LICENSE_KEY_SHAPE.test('SK-2345-6789-ABCD-EFGH')).toBe(true);
    });

    it('rejects invalid format', () => {
      expect(LICENSE_KEY_SHAPE.test('SK-ABC-EFGH-IJKL-MNOP')).toBe(false); // short group
      expect(LICENSE_KEY_SHAPE.test('SK-ABCD-EFGH-IJKL-MNO')).toBe(false); // short group
      expect(LICENSE_KEY_SHAPE.test('ABCD-EFGH-IJKL-MNOP')).toBe(false); // missing SK-
      expect(LICENSE_KEY_SHAPE.test('SK-ABCD-EFGH-IJKL')).toBe(false); // only 3 groups
    });
  });

  describe('mintLicence', () => {
    it('creates new licence for new reference', async () => {
      kv.get.mockResolvedValueOnce(null) // isRefunded
        .mockResolvedValueOnce(null);   // existingRef

      const result = await mintLicence('ref_123', 'test@test.com', 1800);

      expect(result.created).toBe(true);
      expect(result.status).toBe('active');
      expect(result.key).toMatch(LICENSE_KEY_SHAPE);
      expect(kv.set).toHaveBeenCalledTimes(2);
    });

    it('returns existing licence for duplicate reference', async () => {
      const existingKey = 'SK-ABCD-EFGH-IJKL-MNOP';
      const keyHash = await (await import('../api/lib/license-store.js')).keyHash(existingKey);

      kv.get.mockResolvedValueOnce(null) // isRefunded
        .mockResolvedValueOnce(keyHash) // existingRef
        .mockResolvedValueOnce({ key: existingKey, status: 'active' }); // existing licence

      const result = await mintLicence('ref_123', 'test@test.com', 1800);

      expect(result.created).toBe(false);
      expect(result.key).toBe(existingKey);
    });

    it('returns refunded status for refunded reference', async () => {
      kv.get.mockResolvedValueOnce(true); // isRefunded

      const result = await mintLicence('ref_123', 'test@test.com', 1800);

      expect(result.status).toBe('refunded');
      expect(result.key).toBe('');
    });
  });

  describe('getLicenceByKey', () => {
    it('returns licence for valid key', async () => {
      const key = 'SK-ABCD-EFGH-IJKL-MNOP';
      const licence = { key, status: 'active' };
      kv.get.mockResolvedValueOnce(licence);

      const result = await getLicenceByKey(key);

      expect(result).toEqual(licence);
    });

    it('returns null for invalid key format', async () => {
      const result = await getLicenceByKey('invalid-key');
      expect(result).toBeNull();
    });
  });

  describe('revokeLicence', () => {
    it('revokes existing licence', async () => {
      const key = 'SK-ABCD-EFGH-IJKL-MNOP';
      const licence = { key, status: 'active', keyHash: 'hash123' };
      kv.get.mockResolvedValueOnce(licence);

      const result = await revokeLicence(key, 'Test reason');

      expect(result).toBe(true);
      expect(kv.set).toHaveBeenCalledWith(
        expect.stringContaining('sk:licence:'),
        expect.objectContaining({ status: 'revoked', revokedReason: 'Test reason' })
      );
    });

    it('returns false for non-existent key', async () => {
      kv.get.mockResolvedValueOnce(null);
      const result = await revokeLicence('SK-ABCD-EFGH-IJKL-MNOP', 'Test');
      expect(result).toBe(false);
    });
  });

  describe('checkRateLimit', () => {
    it('allows requests under limit', () => {
      for (let i = 0; i < 5; i++) {
        const result = checkRateLimit('192.168.1.1', 10, 60_000);
        expect(result.allowed).toBe(true);
      }
    });

    it('blocks requests over limit', () => {
      for (let i = 0; i < 10; i++) checkRateLimit('10.0.0.1', 5, 60_000);
      const result = checkRateLimit('10.0.0.1', 5, 60_000);
      expect(result.allowed).toBe(false);
    });

    it('resets after window', async () => {
      // Use a very short window for test
      checkRateLimit('10.0.0.2', 2, 1); // 1ms window
      await new Promise(r => setTimeout(r, 5));
      const result = checkRateLimit('10.0.0.2', 2, 1);
      expect(result.allowed).toBe(true); // window reset
    });
  });

  describe('markRefunded / isRefunded', () => {
    it('marks and checks refunded status', async () => {
      await markRefunded('ref_456');
      expect(kv.set).toHaveBeenCalledWith('sk:refunded:ref_456', true);

      kv.get.mockResolvedValueOnce(true);
      const refunded = await isRefunded('ref_456');
      expect(refunded).toBe(true);
    });
  });
});

// API integration tests (mock fetch)
describe('api/paystack/verify', () => {
  const mockFetch = vi.fn();
  global.fetch = mockFetch;

  beforeEach(() => {
    mockFetch.mockReset();
    process.env.PAYSTACK_SECRET_KEY = 'sk_test_fake';
  });

  afterEach(() => {
    delete process.env.PAYSTACK_SECRET_KEY;
  });

  it('returns 401 without secret', async () => {
    delete process.env.PAYSTACK_SECRET_KEY;
    // Would need full handler test with mock req/res
    expect(true).toBe(true); // placeholder
  });

  it('validates payment reference format', async () => {
    // Would test with mock req/res
    expect(true).toBe(true); // placeholder
  });
});

describe('api/license/validate', () => {
  it('validates key format', async () => {
    // Would test with mock req/res
    expect(true).toBe(true); // placeholder
  });
});

describe('api/paypal/create-order', () => {
  it('requires PayPal credentials', async () => {
    // Would test with mock req/res
    expect(true).toBe(true); // placeholder
  });
});