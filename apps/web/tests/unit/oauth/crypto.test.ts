import { describe, expect, it } from 'vitest';
import { generateToken, hashToken, verifyPkceS256 } from '@/server/oauth/crypto';

describe('oauth crypto', () => {
  it('generates prefixed base64url tokens', () => {
    expect(generateToken('bkm_')).toMatch(/^bkm_[A-Za-z0-9_-]{43}$/);
    expect(generateToken('cid_')).toMatch(/^cid_[A-Za-z0-9_-]{43}$/);
    expect(generateToken('bkm_')).not.toBe(generateToken('bkm_'));
  });

  it('hashes to sha256 hex', () => {
    expect(hashToken('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('verifies the RFC 7636 appendix B vector', () => {
    expect(
      verifyPkceS256(
        'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk',
        'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
      ),
    ).toBe(true);
  });

  it('rejects a wrong verifier', () => {
    expect(verifyPkceS256('wrong-verifier', 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')).toBe(
      false,
    );
  });
});
