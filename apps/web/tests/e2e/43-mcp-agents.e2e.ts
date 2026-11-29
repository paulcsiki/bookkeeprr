import { createHash, randomBytes } from 'node:crypto';
import { test, expect } from '@playwright/test';
import { composeDownUp } from './fixtures/compose';
import { createFirstAdmin, signIn } from './helpers/auth';
import { BASE } from './helpers/api';

test.describe.configure({ timeout: 180_000 });

const ADMIN = { username: 'admin', password: 'hunter22' };
// The first-run wizard registers the admin by email (see helpers/auth.ts).
const ADMIN_LOGIN = 'admin@example.com';
const AGENT_NAME = 'E2E Agent';
const REDIRECT_URI = 'http://127.0.0.1:45555/callback';
const MCP_URL = `${BASE}/api/mcp`;

type McpTool = { name: string; annotations?: { readOnlyHint?: boolean } };

test.beforeAll(async ({ browser }) => {
  composeDownUp();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await createFirstAdmin(page, ADMIN);
  await ctx.close();
});

function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

/** POST one JSON-RPC message to /api/mcp; parses a JSON or SSE body. */
async function mcpRpc(
  token: string,
  method: string,
  params?: object,
): Promise<{ status: number; body: unknown }> {
  const res = await fetch(MCP_URL, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-06-18',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, ...(params ? { params } : {}) }),
  });
  const text = await res.text();
  if (text === '') return { status: res.status, body: null };
  if ((res.headers.get('content-type') ?? '').includes('text/event-stream')) {
    const last = text
      .split('\n')
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice('data:'.length).trim())
      .filter((d) => d !== '')
      .at(-1);
    return { status: res.status, body: last === undefined ? null : JSON.parse(last) };
  }
  try {
    return { status: res.status, body: JSON.parse(text) };
  } catch {
    return { status: res.status, body: text };
  }
}

async function listTools(token: string): Promise<McpTool[]> {
  const res = await mcpRpc(token, 'tools/list');
  expect(res.status, `tools/list failed: ${JSON.stringify(res.body)}`).toBe(200);
  return (res.body as { result: { tools: McpTool[] } }).result.tools;
}

test.describe('MCP agent sign-in and management', () => {
  test('consent, token exchange, read-only tools, manual token and revoke', async ({ page }) => {
    // 1. Register a client (open dynamic client registration).
    const reg = await page.request.post('/api/oauth/register', {
      data: { client_name: AGENT_NAME, redirect_uris: [REDIRECT_URI] },
    });
    expect(reg.ok(), `register failed: ${await reg.text()}`).toBe(true);
    const { client_id: clientId } = (await reg.json()) as { client_id: string };

    // 2. Authorize URL with a PKCE pair.
    const { verifier, challenge } = pkcePair();
    const authorize = new URL('/oauth/authorize', BASE);
    authorize.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state: 'xyz',
      resource: MCP_URL,
    }).toString();

    // 3. Signed out: the link goes through /login and comes back to the consent page.
    await page.goto(authorize.toString());
    await page.waitForURL((u) => u.pathname === '/login');
    const next = new URL(page.url()).searchParams.get('next') ?? '';
    expect(next).toContain('/oauth/authorize?');
    expect(next).toContain(`client_id=${clientId}`);
    expect(next).toContain('state=xyz');
    await page.locator('#username').fill(ADMIN_LOGIN);
    await page.locator('#password').fill(ADMIN.password);
    await page.getByRole('button', { name: /^Sign in$/i }).click();
    await page.waitForURL((u) => u.pathname === '/oauth/authorize');
    const back = new URL(page.url());
    expect(back.searchParams.get('client_id')).toBe(clientId);
    expect(back.searchParams.get('code_challenge')).toBe(challenge);
    expect(back.searchParams.get('resource')).toBe(MCP_URL);
    expect(back.searchParams.get('redirect_uri')).toBe(REDIRECT_URI);
    expect(back.searchParams.get('state')).toBe('xyz');
    await expect(
      page.getByRole('heading', { name: /E2E Agent\s*wants to act as you/ }),
    ).toBeVisible();
    await expect(page.getByText('Name not verified')).toBeVisible();

    // 4. Pick 7 days + Read-only, approve, catch the redirect back to the agent.
    let callback: URL | null = null;
    await page.route('http://127.0.0.1:45555/**', async (route) => {
      callback = new URL(route.request().url());
      await route.fulfill({ status: 200, contentType: 'text/plain', body: 'ok' });
    });
    await page
      .getByRole('radiogroup', { name: 'Duration' })
      .getByRole('radio', { name: '7 days' })
      .click();
    await page
      .getByRole('radiogroup', { name: 'Access' })
      .getByRole('radio', { name: /Read-only/ })
      .click();
    await page.getByRole('button', { name: 'Approve for 7 days' }).click();
    await expect.poll(() => callback?.toString() ?? null).not.toBeNull();
    const cb = callback as unknown as URL;
    expect(`${cb.origin}${cb.pathname}`).toBe(REDIRECT_URI);
    expect(cb.searchParams.get('state')).toBe('xyz');
    const code = cb.searchParams.get('code');
    expect(code).toBeTruthy();

    // 5. Exchange the code and list tools: a read-only grant only sees read-only tools.
    const tokenRes = await fetch(`${BASE}/api/oauth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: code!,
        redirect_uri: REDIRECT_URI,
        client_id: clientId,
        code_verifier: verifier,
        resource: MCP_URL,
      }).toString(),
    });
    expect(tokenRes.status, `token exchange failed: ${await tokenRes.clone().text()}`).toBe(200);
    const { access_token: accessToken } = (await tokenRes.json()) as { access_token: string };
    expect(accessToken).toBeTruthy();

    const readTools = await listTools(accessToken);
    expect(readTools.length).toBeGreaterThan(0);
    for (const t of readTools) {
      expect(t.annotations?.readOnlyHint, `${t.name} should be read-only`).toBe(true);
    }

    // 6. Account -> AI agents: the agent is listed as Read-only.
    await page.unroute('http://127.0.0.1:45555/**');
    await page.goto('/account/ai-agents');
    const table = page.getByRole('table', { name: 'Connected agents' });
    const agentRow = table.getByRole('row').filter({ hasText: AGENT_NAME });
    await expect(agentRow).toBeVisible();
    await expect(agentRow.getByText('Read-only')).toBeVisible();
    // The granted duration: expires about 7 days from now.
    const expiresIso = await agentRow
      .getByRole('cell')
      .nth(2)
      .locator('time')
      .getAttribute('datetime');
    const msLeft = Date.parse(expiresIso ?? '') - Date.now();
    const DAY = 24 * 60 * 60 * 1000;
    expect(msLeft).toBeGreaterThan(7 * DAY - 10 * 60 * 1000);
    expect(msLeft).toBeLessThanOrEqual(7 * DAY);

    // Manual token: Full access, 30 days (the default); shown once.
    await page.getByRole('button', { name: 'Create a token' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('#agent-token-name').fill('E2E headless');
    await dialog
      .getByRole('radiogroup', { name: 'Duration' })
      .getByRole('radio', { name: '30 days' })
      .click();
    await dialog.getByRole('radio', { name: /Full access/ }).click();
    await dialog.getByRole('button', { name: 'Create token' }).click();
    await expect(dialog.getByRole('heading', { name: 'Copy your token now' })).toBeVisible();
    const manualToken = ((await dialog.locator('code').textContent()) ?? '').trim();
    expect(manualToken).toMatch(/^bkm_/);
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toBeHidden();
    const manualRow = table.getByRole('row').filter({ hasText: 'E2E headless' });
    await expect(manualRow).toBeVisible();
    await expect(manualRow.getByText('Manual')).toBeVisible();
    await expect(manualRow.getByText('Full access', { exact: true })).toBeVisible();
    // The token is not retrievable again from the page.
    await expect(page.getByText(manualToken)).toHaveCount(0);

    // A full-access token sees write tools too.
    const fullTools = await listTools(manualToken);
    expect(fullTools.some((t) => t.annotations?.readOnlyHint !== true)).toBe(true);

    // Revoke the OAuth agent: its token stops working.
    await agentRow.getByRole('button', { name: `Revoke ${AGENT_NAME}` }).click();
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toContainText(`Revoke ${AGENT_NAME}?`);
    await confirm.getByRole('button', { name: 'Revoke', exact: true }).click();
    await expect(table.getByRole('row').filter({ hasText: AGENT_NAME })).toHaveCount(0);
    const afterRevoke = await mcpRpc(accessToken, 'tools/list');
    expect(afterRevoke.status).toBe(401);
    // The manual token is unaffected.
    expect((await mcpRpc(manualToken, 'tools/list')).status).toBe(200);
  });

  test('denying sends access_denied back to the agent', async ({ page }) => {
    const reg = await page.request.post('/api/oauth/register', {
      data: { client_name: 'E2E Denied Agent', redirect_uris: [REDIRECT_URI] },
    });
    expect(reg.ok(), `register failed: ${await reg.text()}`).toBe(true);
    const { client_id: clientId } = (await reg.json()) as { client_id: string };
    const { challenge } = pkcePair();
    const authorize = new URL('/oauth/authorize', BASE);
    authorize.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      state: 'nope',
      resource: MCP_URL,
    }).toString();

    await signIn(page, ADMIN.username, ADMIN.password);
    let callback: URL | null = null;
    await page.route('http://127.0.0.1:45555/**', async (route) => {
      callback = new URL(route.request().url());
      await route.fulfill({ status: 200, contentType: 'text/plain', body: 'ok' });
    });
    await page.goto(authorize.toString());
    await page.getByRole('button', { name: 'Deny' }).click();
    await expect.poll(() => callback?.toString() ?? null).not.toBeNull();
    const cb = callback as unknown as URL;
    expect(`${cb.origin}${cb.pathname}`).toBe(REDIRECT_URI);
    expect(cb.searchParams.get('error')).toBe('access_denied');
    expect(cb.searchParams.get('state')).toBe('nope');
    expect(cb.searchParams.get('code')).toBeNull();
    await page.unroute('http://127.0.0.1:45555/**');
  });

  test('an invalid sign-in link shows an error and stays on bookkeeprr', async ({ page }) => {
    await signIn(page, ADMIN.username, ADMIN.password);
    await page.goto(
      '/oauth/authorize?client_id=nope&redirect_uri=http://evil/cb&response_type=code',
    );
    await expect(
      page.getByRole('heading', { name: 'This sign-in link is not valid' }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /Approve/ })).toHaveCount(0);
    const url = new URL(page.url());
    expect(url.origin).toBe(BASE);
    expect(url.pathname).toBe('/oauth/authorize');
  });
});
