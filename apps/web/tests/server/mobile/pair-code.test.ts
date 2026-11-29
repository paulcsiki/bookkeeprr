import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { seedDb, type SeedHandle } from '../../integration/helpers/seed';
import { insertUser, updateUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';
import { withCookiesShim } from '../../helpers/cookies-shim';
import { POST } from '@/app/api/mobile/pair-code/route';
import { POST as EXCHANGE } from '@/app/api/mobile/exchange/route';
import * as exchangeCodes from '@/server/mobile/exchange-codes';
import {
  PAIR_CODE_TTL_MS,
  createExchangeCode,
  consumeExchangeCode,
} from '@/server/mobile/exchange-codes';
import { validateBearerToken } from '@/server/mobile/tokens';
import { queryAuditEvents } from '@/server/db/audit';
import { generateApiKey } from '@/server/db/api-keys';

let h: SeedHandle;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => {
  vi.restoreAllMocks();
  h.cleanup();
});

async function makeUserWithSession(
  username = 'qr-user',
): Promise<{ userId: number; cookie: string }> {
  const user = await insertUser({
    username,
    passwordHash: await hashPassword('hunter22'),
    role: 'user',
    mustChangePassword: false,
  });
  const session = await createSession({ userId: user.id, userAgent: 'Browser', ipAddress: null });
  return { userId: user.id, cookie: `bookkeeprr_session=${session.token}` };
}

function mintReq(
  cookie: string | null,
  opts: { body?: string; headers?: Record<string, string> } = {},
): Request {
  const headers: Record<string, string> = { ...opts.headers };
  if (cookie !== null) headers.cookie = cookie;
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  return withCookiesShim(
    new Request('http://localhost/api/mobile/pair-code', {
      method: 'POST',
      headers,
      ...(opts.body !== undefined ? { body: opts.body } : {}),
    }),
  );
}

async function mint(cookie: string, body?: unknown): Promise<string> {
  const res = await POST(mintReq(cookie, body === undefined ? {} : { body: JSON.stringify(body) }));
  expect(res.status).toBe(200);
  return ((await res.json()) as { code: string }).code;
}

function exchangeReq(code: string): Request {
  return new Request('http://localhost/api/mobile/exchange', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ exchange_code: code }),
  });
}

describe('POST /api/mobile/pair-code', () => {
  it('refuses a temporary-password user with 403 must_change_password', async () => {
    const { userId, cookie } = await makeUserWithSession('temp-pw');
    await updateUser(userId, { mustChangePassword: true });
    const res = await POST(mintReq(cookie));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ message: 'must_change_password' });
  });

  it('rejects an unauthenticated caller with 401', async () => {
    await makeUserWithSession();
    const res = await POST(mintReq(null));
    expect(res.status).toBe(401);
  });

  it('mints a code that expires about five minutes out', async () => {
    const { cookie } = await makeUserWithSession();
    const before = Date.now();
    const res = await POST(mintReq(cookie));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { code: string; expires_at: string };
    expect(body.code).toMatch(/^[A-Za-z0-9_-]+$/);
    const expMs = Date.parse(body.expires_at);
    expect(Number.isFinite(expMs)).toBe(true);
    // Reported expiry is computed from the same TTL constant, so it lands in a
    // tight window around now + TTL.
    expect(expMs).toBeGreaterThanOrEqual(before + PAIR_CODE_TTL_MS - 5_000);
    expect(expMs).toBeLessThanOrEqual(before + PAIR_CODE_TTL_MS + 5_000);
  });

  it('mints a code the mobile exchange route redeems for a bearer token', async () => {
    const { userId, cookie } = await makeUserWithSession();
    const minted = (await (await POST(mintReq(cookie))).json()) as { code: string };
    const res = await EXCHANGE(exchangeReq(minted.code));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { token: string; refresh_token: string };
    expect(await validateBearerToken(body.token)).toBe(userId);
  });

  it('is single-use: a second redemption of the same code is rejected', async () => {
    const { cookie } = await makeUserWithSession();
    const minted = (await (await POST(mintReq(cookie))).json()) as { code: string };
    expect((await EXCHANGE(exchangeReq(minted.code))).status).toBe(200);
    const second = await EXCHANGE(exchangeReq(minted.code));
    expect(second.status).toBe(401);
  });

  it('refuses to mint for a disabled user', async () => {
    const { userId, cookie } = await makeUserWithSession();
    await updateUser(userId, { disabled: true });
    const res = await POST(mintReq(cookie));
    expect(res.status).toBe(401);
  });

  it('records an audit event on a successful mint, without ever logging the code itself (regression: finding 5)', async () => {
    const { userId, cookie } = await makeUserWithSession('qr-audit-user');
    const res = await POST(mintReq(cookie));
    expect(res.status).toBe(200);
    const { code } = (await res.json()) as { code: string };

    const { rows } = await queryAuditEvents(
      { action: 'mobile.pair_code_mint' },
      { limit: 10, offset: 0 },
    );
    expect(rows).toHaveLength(1);
    const event = rows[0]!;
    expect(event.actorKind).toBe('user');
    expect(event.actorUserId).toBe(userId);
    expect(event.actorUsername).toBe('qr-audit-user');

    // The whole point of this event is that the code is otherwise
    // unrecoverable once minted - it must never itself end up in the log it
    // is supposed to help audit.
    const serialized = JSON.stringify(event);
    expect(serialized).not.toContain(code);
  });

  it('does not record an audit event when the mint is rejected (unauthenticated)', async () => {
    await makeUserWithSession();
    await POST(mintReq(null));
    const { rows } = await queryAuditEvents(
      { action: 'mobile.pair_code_mint' },
      { limit: 10, offset: 0 },
    );
    expect(rows).toHaveLength(0);
  });

  describe('replaces (regenerate)', () => {
    it('revokes the replaced code: the old code no longer redeems, the new one does', async () => {
      const { cookie } = await makeUserWithSession();
      const a = await mint(cookie);
      const b = await mint(cookie, { replaces: a });
      expect((await EXCHANGE(exchangeReq(a))).status).toBe(401);
      expect((await EXCHANGE(exchangeReq(b))).status).toBe(200);
    });

    it("never revokes another user's code named in replaces", async () => {
      const alice = await makeUserWithSession('alice');
      const bob = await makeUserWithSession('bob');
      const aliceCode = await mint(alice.cookie);
      await mint(bob.cookie, { replaces: aliceCode });
      const res = await EXCHANGE(exchangeReq(aliceCode));
      expect(res.status).toBe(200);
      const body = (await res.json()) as { token: string };
      expect(await validateBearerToken(body.token)).toBe(alice.userId);
    });

    it('still mints when replaces names an unknown code', async () => {
      const { cookie } = await makeUserWithSession();
      const fresh = await mint(cookie, { replaces: 'no-such-code' });
      expect((await EXCHANGE(exchangeReq(fresh))).status).toBe(200);
    });

    it('still mints when replaces names an already redeemed code', async () => {
      const { cookie } = await makeUserWithSession();
      const a = await mint(cookie);
      expect((await EXCHANGE(exchangeReq(a))).status).toBe(200);
      const fresh = await mint(cookie, { replaces: a });
      expect((await EXCHANGE(exchangeReq(fresh))).status).toBe(200);
    });

    it('treats a non-string replaces, malformed JSON, or an empty body as no body', async () => {
      const { cookie } = await makeUserWithSession();
      const keep = await mint(cookie);
      for (const body of [JSON.stringify({ replaces: 42 }), '{not json', '', 'null']) {
        const res = await POST(mintReq(cookie, { body }));
        expect(res.status).toBe(200);
      }
      expect((await EXCHANGE(exchangeReq(keep))).status).toBe(200);
    });

    it("leaves the same user's other codes (including a login handoff code) untouched", async () => {
      const { userId, cookie } = await makeUserWithSession();
      const handoff = await createExchangeCode(userId);
      const other = await mint(cookie);
      const a = await mint(cookie);
      await mint(cookie, { replaces: a });
      expect(await consumeExchangeCode(handoff)).toBe(userId);
      expect((await EXCHANGE(exchangeReq(other))).status).toBe(200);
    });

    it('records replaced: true in the mint audit metadata only when a code was revoked', async () => {
      const { cookie } = await makeUserWithSession();
      const a = await mint(cookie);
      await mint(cookie, { replaces: a });
      await mint(cookie, { replaces: 'no-such-code' });
      const { rows } = await queryAuditEvents(
        { action: 'mobile.pair_code_mint' },
        { limit: 10, offset: 0 },
      );
      expect(rows).toHaveLength(3);
      const replacedFlags = rows.map(
        (r) => (JSON.parse(r.metadataJson ?? '{}') as { replaced?: boolean }).replaced,
      );
      expect(replacedFlags.filter((f) => f === true)).toHaveLength(1);
      expect(replacedFlags.filter((f) => f === undefined)).toHaveLength(2);
      expect(JSON.stringify(rows)).not.toContain(a);
    });
  });

  it('accepts a mobile Bearer token from /api/mobile/exchange', async () => {
    const { userId, cookie } = await makeUserWithSession();
    const pairing = await mint(cookie);
    const exchanged = (await (await EXCHANGE(exchangeReq(pairing))).json()) as { token: string };
    const res = await POST(
      mintReq(null, { headers: { authorization: `Bearer ${exchanged.token}` } }),
    );
    expect(res.status).toBe(200);
    const { code } = (await res.json()) as { code: string };
    const redeemed = (await (await EXCHANGE(exchangeReq(code))).json()) as { token: string };
    expect(await validateBearerToken(redeemed.token)).toBe(userId);
  });

  it('refuses a personal API key with 403 (no laundering into a mobile token)', async () => {
    const { userId } = await makeUserWithSession('key-holder');
    const key = await generateApiKey(userId, 'scripts');
    const res = await POST(
      mintReq(null, { headers: { authorization: `Bearer ${key.plaintext}` } }),
    );
    expect(res.status).toBe(403);
    expect(((await res.json()) as { message: string }).message).toMatch(/API key/);
    const { rows } = await queryAuditEvents(
      { action: 'mobile.pair_code_mint' },
      { limit: 10, offset: 0 },
    );
    expect(rows).toHaveLength(0);
  });

  it('still mints when revoking the replaced code throws', async () => {
    const { cookie } = await makeUserWithSession();
    const a = await mint(cookie);
    vi.spyOn(exchangeCodes, 'deleteUnredeemedCode').mockRejectedValue(new Error('db locked'));
    const fresh = await mint(cookie, { replaces: a });
    expect((await EXCHANGE(exchangeReq(fresh))).status).toBe(200);
  });

  it('ignores an oversized body without revoking the named code', async () => {
    const { cookie } = await makeUserWithSession();
    const a = await mint(cookie);
    const big = JSON.stringify({ replaces: a, pad: 'x'.repeat(5000) });
    const res = await POST(mintReq(cookie, { body: big }));
    expect(res.status).toBe(200);
    expect((await EXCHANGE(exchangeReq(a))).status).toBe(200);
  });
});
