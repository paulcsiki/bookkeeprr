/**
 * A private peer that forwards X-Forwarded-For but is not a trusted proxy is
 * almost certainly a reverse proxy missing from the list: every client then
 * shares its IP. It is logged once and shown to admins in the forward-auth
 * config GET (`proxyWarning`), until the address is trusted.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../../helpers/seed';
import { GET } from '@/app/api/auth/forward-auth/config/route';
import { expectShape } from '../../../helpers/assert-spec';
import { ForwardAuthConfigResponse } from '@/server/openapi/schemas/auth';
import { forwardAuthConfigSetting } from '@/server/db/settings/forward-auth';
import { extractClientIp } from '@/server/auth/forward-auth/peer';
import {
  resetUntrustedProxyWarning,
  untrustedProxyWarning,
} from '@/server/auth/forward-auth/proxy-warning';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  resetUntrustedProxyWarning();
});
afterEach(() => {
  h.cleanup();
  resetUntrustedProxyWarning();
});

function hit(peer: string, xff: string | null): Request {
  const headers: Record<string, string> = { 'x-bookkeeprr-peer': peer };
  if (xff !== null) headers['x-forwarded-for'] = xff;
  return new Request('http://localhost/api/auth/login', { method: 'POST', headers });
}

async function getConfig(): Promise<Response> {
  const admin = await insertUser({
    username: 'admin',
    passwordHash: await hashPassword('hunter22'),
    role: 'admin',
    mustChangePassword: false,
  });
  const s = await createSession({ userId: admin.id, userAgent: null, ipAddress: null });
  return GET(
    new Request('http://localhost/api/auth/forward-auth/config', {
      headers: { cookie: `bookkeeprr_session=${s.token}` },
    }),
  );
}

describe('untrusted proxy detection', () => {
  it('a private peer forwarding X-Forwarded-For without being trusted is flagged', async () => {
    expect(extractClientIp(hit('172.17.0.1', '203.0.113.9'))).toBe('172.17.0.1');
    expect(untrustedProxyWarning()?.peerIp).toBe('172.17.0.1');
    const res = await getConfig();
    const body = await expectShape(
      ForwardAuthConfigResponse,
      res,
      'GET /api/auth/forward-auth/config',
    );
    expect(body.proxyWarning?.peerIp).toBe('172.17.0.1');
    expect(typeof body.proxyWarning?.detectedAt).toBe('string');
  });

  it('a public peer, or a request without X-Forwarded-For, is not flagged', async () => {
    extractClientIp(hit('203.0.113.50', '198.51.100.1'));
    extractClientIp(hit('192.168.1.10', null));
    expect(untrustedProxyWarning()).toBeNull();
    const body = (await (await getConfig()).json()) as { proxyWarning: unknown };
    expect(body.proxyWarning).toBeNull();
  });

  it('a trusted proxy is not flagged, and trusting it clears an earlier warning', async () => {
    extractClientIp(hit('10.0.0.5', '203.0.113.9'));
    expect(untrustedProxyWarning()).not.toBeNull();
    await forwardAuthConfigSetting.set({
      enabled: false,
      trustedProxies: ['10.0.0.0/8'],
      userHeader: 'Remote-User',
      emailHeader: 'Remote-Email',
      groupsHeader: 'Remote-Groups',
      autoCreateUsers: true,
      allowedGroups: [],
      adminGroups: [],
    });
    expect(extractClientIp(hit('10.0.0.5', '203.0.113.9'))).toBe('203.0.113.9');
    const body = (await (await getConfig()).json()) as { proxyWarning: unknown };
    expect(body.proxyWarning).toBeNull();
  });

  it('reports the busiest untrusted peer, not whichever client sent the header first', async () => {
    // A device on the LAN sends a hand-made X-Forwarded-For first...
    extractClientIp(hit('192.168.1.50', '1.2.3.4'));
    // ...then the real reverse proxy forwards everyone's traffic.
    for (let i = 0; i < 5; i++) extractClientIp(hit('172.17.0.1', `203.0.113.${i}`));
    expect(untrustedProxyWarning()?.peerIp).toBe('172.17.0.1');
    const body = (await (await getConfig()).json()) as { proxyWarning: { peerIp: string } };
    expect(body.proxyWarning.peerIp).toBe('172.17.0.1');
  });

  it('the reported address is always the TCP peer, never a forwarded entry', () => {
    extractClientIp(hit('10.1.2.3', '10.9.9.9, 192.168.7.7'));
    expect(untrustedProxyWarning()?.peerIp).toBe('10.1.2.3');
  });

  it('without the server wrapper (no trustworthy peer) nothing is recorded', () => {
    const prevEnv = process.env.NODE_ENV;
    const prevStamp = process.env.BOOKKEEPRR_PEER_STAMPED;
    delete process.env.BOOKKEEPRR_PEER_STAMPED;
    process.env.BOOKKEEPRR_DEV_PEER_FROM_XFF = '1';
    try {
      // In development the peer can come from X-Forwarded-For itself.
      extractClientIp(hit('172.17.0.1', '10.6.6.6'));
      expect(untrustedProxyWarning()).toBeNull();
    } finally {
      process.env.BOOKKEEPRR_PEER_STAMPED = prevStamp;
      delete process.env.BOOKKEEPRR_DEV_PEER_FROM_XFF;
      (process.env as Record<string, string | undefined>).NODE_ENV = prevEnv;
    }
  });
});
