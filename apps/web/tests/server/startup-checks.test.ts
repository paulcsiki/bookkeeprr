import { describe, expect, it } from 'vitest';
import { peerStampWarning, signingSecretWarning } from '@/server/startup-checks';

describe('peerStampWarning', () => {
  it('warns in production when the server was not started through the wrapper', () => {
    const msg = peerStampWarning({ NODE_ENV: 'production' });
    expect(msg).toMatch(/server-wrapper\.mjs/);
  });

  it('is quiet behind the wrapper, and outside production', () => {
    expect(peerStampWarning({ NODE_ENV: 'production', BOOKKEEPRR_PEER_STAMPED: '1' })).toBeNull();
    expect(peerStampWarning({ NODE_ENV: 'development' })).toBeNull();
    expect(peerStampWarning({ NODE_ENV: 'test' })).toBeNull();
  });
});

describe('signingSecretWarning', () => {
  it('is quiet when the secret is unset or long enough', () => {
    expect(signingSecretWarning({})).toBeNull();
    expect(signingSecretWarning({ BOOKKEEPRR_SESSION_SECRET: 'x'.repeat(32) })).toBeNull();
  });

  it('warns about a too-short secret without echoing it', () => {
    const w = signingSecretWarning({ BOOKKEEPRR_SESSION_SECRET: 'short-one' });
    expect(w).toContain('BOOKKEEPRR_SESSION_SECRET');
    expect(w).not.toContain('short-one');
  });
});
