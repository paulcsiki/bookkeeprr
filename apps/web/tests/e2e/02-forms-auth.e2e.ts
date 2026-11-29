import { test, expect } from '@playwright/test';
import { composeDownUp } from './fixtures/compose';
import { createFirstAdmin, signIn } from './helpers/auth';

test.describe.configure({ timeout: 180_000 });

test.beforeAll(async ({ browser }) => {
  composeDownUp();
  // Bootstrap admin once for the file — each test runs in its own context.
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await createFirstAdmin(page, { username: 'admin', password: 'hunter22' });
  await ctx.close();
});

test.describe('Forms auth', () => {
  test('admin can sign in via the form', async ({ page, context }) => {
    await signIn(page, 'admin', 'hunter22');
    await expect(page).not.toHaveURL(/\/login/);
    const cookies = await context.cookies();
    expect(cookies.find((c) => c.name === 'bookkeeprr_session')).toBeDefined();
  });

  test('bad password keeps user on /login', async ({ page, context }) => {
    await page.goto('/login');
    await page.locator('#username').fill('admin');
    await page.locator('#password').fill('wrongpwd');
    await page.getByRole('button', { name: /^Sign in$/i }).click();
    await expect(page.locator('.login-card').getByRole('alert')).toHaveText(
      'Wrong email or password.',
    );
    await expect(page.locator('#password')).toHaveAttribute('aria-invalid', 'true');
    await expect(page).toHaveURL(/\/login/);
    const cookies = await context.cookies();
    expect(cookies.find((c) => c.name === 'bookkeeprr_session')).toBeUndefined();
  });

  test('logout via context.clearCookies() leaves no session cookie', async ({ page, context }) => {
    await signIn(page, 'admin', 'hunter22');
    let cookies = await context.cookies();
    expect(cookies.find((c) => c.name === 'bookkeeprr_session')).toBeDefined();
    await context.clearCookies();
    cookies = await context.cookies();
    expect(cookies.find((c) => c.name === 'bookkeeprr_session')).toBeUndefined();
  });

  test('unauthenticated /library redirects to /login with next param', async ({ page }) => {
    // Fresh context — no cookies set.
    await page.goto('/library');
    await expect(page).toHaveURL(/\/login/);
    const url = new URL(page.url());
    expect(url.searchParams.get('next')).toBe('/library');
  });

  test('after sign-in, /api/auth/me reports the authenticated user', async ({ page }) => {
    await signIn(page, 'admin', 'hunter22');
    const r = await page.request.get('/api/auth/me');
    expect(r.ok()).toBe(true);
    // The redesigned onboarding registers the admin by email and stores the
    // email as the username (see helpers/auth.ts → loginId).
    const body = (await r.json()) as { user: { username: string } | null };
    expect(body.user?.username).toBe('admin@example.com');
  });

  test('Keep me signed in on sets a 30-day cookie', async ({ page, context }) => {
    await page.goto('/login');
    await page.locator('#username').fill('admin@example.com');
    await page.locator('#password').fill('hunter22');
    await expect(page.getByRole('switch', { name: /Keep me signed in/ })).toBeChecked();
    await page.getByRole('button', { name: /^Sign in$/i }).click();
    await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 15_000 });
    const cookie = (await context.cookies()).find((c) => c.name === 'bookkeeprr_session');
    expect(cookie).toBeDefined();
    // Max-Age 30 days: the expiry is roughly 30 days out (allow clock slack).
    expect(cookie!.expires).toBeGreaterThan(Date.now() / 1000 + 29 * 24 * 3600);
  });

  test('Keep me signed in off sets a browser-session cookie', async ({ page, context }) => {
    await page.goto('/login');
    await page.locator('#username').fill('admin@example.com');
    await page.locator('#password').fill('hunter22');
    await page.getByRole('switch', { name: /Keep me signed in/ }).click();
    await page.getByRole('button', { name: /^Sign in$/i }).click();
    await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 15_000 });
    const cookie = (await context.cookies()).find((c) => c.name === 'bookkeeprr_session');
    expect(cookie).toBeDefined();
    // No Max-Age / Expires: Playwright reports a session cookie as -1.
    expect(cookie!.expires).toBe(-1);
  });

  test('a temporary password is replaced inline, then lands in the app', async ({
    browser,
    page,
  }) => {
    await signIn(page, 'admin', 'hunter22');
    const created = await page.request.post('/api/users', {
      data: { username: 'mira', password: 'temporary1', role: 'user', mustChangePassword: true },
    });
    expect(created.status(), await created.text()).toBeLessThan(400);

    const ctx = await browser.newContext();
    const mira = await ctx.newPage();
    await mira.goto('/login?next=/library');
    await mira.locator('#username').fill('mira');
    await mira.locator('#password').fill('temporary1');
    await mira.getByRole('button', { name: /^Sign in$/i }).click();
    await expect(mira.getByRole('heading', { name: 'Choose your password' })).toBeVisible();
    await expect(mira).toHaveURL(/\/login/);
    await mira.locator('#new-password').fill('Mira-own-pw1');
    await mira.locator('#confirm-password').fill('Mira-own-pw1');
    await mira.getByRole('button', { name: /Save and continue/ }).click();
    await mira.waitForURL((url) => url.pathname === '/library', { timeout: 15_000 });

    // The new password works and the temporary one does not.
    const fresh = await browser.newContext();
    const ok = await fresh.request.post('/api/auth/login', {
      data: { username: 'mira', password: 'Mira-own-pw1' },
    });
    expect(ok.ok()).toBe(true);
    expect(
      ((await ok.json()) as { user: { mustChangePassword: boolean } }).user.mustChangePassword,
    ).toBe(false);
    const old = await fresh.request.post('/api/auth/login', {
      data: { username: 'mira', password: 'temporary1' },
    });
    expect(old.status()).toBe(401);
    await fresh.close();
    await ctx.close();
  });
});
