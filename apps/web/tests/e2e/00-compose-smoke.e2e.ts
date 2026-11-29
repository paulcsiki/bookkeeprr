import { test, expect } from '@playwright/test';
import { composeDownUp } from './fixtures/compose';
import { CADDY_URL, OAUTH_PORT } from './helpers/ports';

test.describe.configure({ timeout: 120_000 });
test.beforeAll(async () => {
  composeDownUp();
});

test.describe('Compose smoke', () => {
  test('bookkeeprr /api/health answers healthy', async ({ request }) => {
    const r = await request.get('/api/health');
    expect(r.ok()).toBe(true);
    const body = (await r.json()) as { status: string };
    expect(body.status).toBe('healthy');
  });

  test('caddy reverse-proxies to bookkeeprr', async ({ request }) => {
    // composeDownUp only waits for bookkeeprr on its own port; caddy starts
    // alongside it and can reset the first connection, so wait for the proxy.
    await expect(async () => {
      const r = await request.get(`${CADDY_URL}/api/health`);
      expect(r.ok()).toBe(true);
    }).toPass({ timeout: 30_000 });
  });

  test('mock-oauth2-server discovery doc reachable', async ({ request }) => {
    // composeDownUp only waits for bookkeeprr; the JVM-based mock can still be
    // starting and reset the first connection, so retry until it answers.
    await expect(async () => {
      const r = await request.get(
        `http://localhost:${OAUTH_PORT}/bookkeeprr/.well-known/openid-configuration`,
      );
      expect(r.ok()).toBe(true);
    }).toPass({ timeout: 60_000 });
  });
});
