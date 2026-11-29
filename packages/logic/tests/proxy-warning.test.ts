import { describe, expect, it } from 'vitest';
import { untrustedProxyAdvice, untrustedProxyLogMessage } from '../src/proxy-warning';

describe('untrustedProxyAdvice', () => {
  it('recommends BOOKKEEPRR_TRUSTED_PROXIES (client IP only) as the fix', () => {
    const a = untrustedProxyAdvice({ peerIp: '172.17.0.1', forwardAuthEnabled: false });
    expect(a.title).toBe('Your reverse proxy is not trusted');
    expect(a.body).toContain('172.17.0.1');
    expect(a.fix).toContain('BOOKKEEPRR_TRUSTED_PROXIES=172.17.0.1');
    expect(a.fix).toMatch(/only/i);
    // Never tells the admin to put it in forward-auth Trusted proxies as the fix.
    expect(a.fix).not.toMatch(/Trusted proxies/);
  });

  it('with forward-auth off, mentions Trusted proxies only for a proxy that does forward-auth', () => {
    const a = untrustedProxyAdvice({ peerIp: '172.17.0.1', forwardAuthEnabled: false });
    expect(a.forwardAuth).toMatch(/only if this proxy also signs users in/i);
    expect(a.forwardAuthRisk).toBeNull();
    expect(a.forwardAuthRiskTitle).toBeNull();
  });

  it('with forward-auth on, warns that a trusted proxy can assert identities and recommends the shared secret', () => {
    const a = untrustedProxyAdvice({ peerIp: '172.17.0.1', forwardAuthEnabled: true });
    expect(a.forwardAuthRisk).not.toBeNull();
    expect(a.forwardAuthRisk).toMatch(/sign in as any user/i);
    expect(a.forwardAuthRisk).toMatch(/shared secret/i);
    expect(a.forwardAuthRisk).toContain('172.17.0.1');
    expect(a.forwardAuthRiskTitle).toBe('Trusting this proxy lets it sign anyone in');
  });

  it('asks the admin to check the address is really their proxy', () => {
    const a = untrustedProxyAdvice({ peerIp: '10.0.0.5', forwardAuthEnabled: false });
    expect(a.body).toMatch(/check/i);
  });

  it('the server log line is the same advice, without the forward-auth risk', () => {
    const line = untrustedProxyLogMessage('172.17.0.1');
    const a = untrustedProxyAdvice({ peerIp: '172.17.0.1', forwardAuthEnabled: false });
    expect(line).toContain(a.title);
    expect(line).toContain(a.body);
    expect(line).toContain(a.fix);
    expect(line).toContain(a.forwardAuth);
  });
});
