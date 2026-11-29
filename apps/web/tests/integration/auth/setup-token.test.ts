import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { countUsers } from '@/server/db/users';
import { resetSignInLimits } from '@/server/auth/sign-in-limiter';
import { POST as registerWeb } from '@/app/api/auth/register-first-admin/route';
import { POST as registerMobile } from '@/app/api/mobile/auth/register-first-admin/route';
import { POST as mediaRoot } from '@/app/api/first-run/media-root/route';
import { GET as handshake } from '@/app/api/mobile/handshake/route';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  resetSignInLimits();
});
afterEach(() => {
  delete process.env.BOOKKEEPRR_SETUP_TOKEN;
  h.cleanup();
});

const body = (extra: Record<string, unknown> = {}) =>
  JSON.stringify({ email: 'owner@example.com', password: 'a-strong-password-1', ...extra });

const post = (url: string, b: string, headers: Record<string, string> = {}) =>
  new Request(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: b,
  });

describe('BOOKKEEPRR_SETUP_TOKEN', () => {
  it('unset: first-admin registration works as before', async () => {
    const res = await registerWeb(post('http://localhost/api/auth/register-first-admin', body()));
    expect(res.status).toBe(201);
  });

  it('set: registration needs the token (body or header)', async () => {
    process.env.BOOKKEEPRR_SETUP_TOKEN = 'let-me-in';
    const none = await registerWeb(post('http://localhost/api/auth/register-first-admin', body()));
    expect(none.status).toBe(403);
    expect(((await none.json()) as { message: string }).message).toContain('setup token');
    const wrong = await registerMobile(
      post('http://localhost/api/mobile/auth/register-first-admin', body({ setupToken: 'nope' })),
    );
    expect(wrong.status).toBe(403);
    expect(await countUsers()).toBe(0);

    const ok = await registerMobile(
      post('http://localhost/api/mobile/auth/register-first-admin', body(), {
        'x-bookkeeprr-setup-token': 'let-me-in',
      }),
    );
    expect(ok.status).toBe(201);
    expect(await countUsers()).toBe(1);
  });

  it('set: the first-run write routes need it while no account exists', async () => {
    process.env.BOOKKEEPRR_SETUP_TOKEN = 'let-me-in';
    const res = await mediaRoot(
      post('http://localhost/api/first-run/media-root', JSON.stringify({ path: '/tmp' })),
    );
    expect(res.status).toBe(403);
  });

  it('the handshake tells the app whether a token is needed', async () => {
    const off = (await (await handshake()).json()) as {
      setup_token_required: boolean;
    };
    expect(off.setup_token_required).toBe(false);
    process.env.BOOKKEEPRR_SETUP_TOKEN = 'let-me-in';
    const on = (await (await handshake()).json()) as {
      setup_token_required: boolean;
    };
    expect(on.setup_token_required).toBe(true);
  });
});
