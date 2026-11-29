import { test, expect } from '@playwright/test';
import { composeDownUp } from './fixtures/compose';
import { createFirstAdmin, signIn } from './helpers/auth';

test.describe.configure({ timeout: 180_000 });

const ADMIN = { username: 'admin', password: 'hunter22' };

test.beforeAll(async ({ browser }) => {
  composeDownUp();

  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await createFirstAdmin(page, ADMIN);
  await ctx.close();
});

test.describe('Account page', () => {
  test('/account rail lists every section and the sole admin cannot delete', async ({ page }) => {
    await signIn(page, ADMIN.username, ADMIN.password);
    await page.goto('/account');
    await expect(page).toHaveURL(/\/account\/profile$/);

    // The AccountRail renders a link per section (ACCOUNT_NAV in
    // components/shell/account-nav.ts).
    const rail = page.getByRole('navigation', { name: 'Account sections' });
    // "Notifications" here is the user's own push toggles; the server's
    // Discord / Apprise messages stay under Settings.
    for (const name of [
      'Profile',
      'Devices',
      'Notifications',
      'API keys',
      'AI agents',
      'Appearance',
    ]) {
      await expect(rail.getByRole('link', { name, exact: true })).toBeVisible();
    }
    // Two-factor is off for this admin, so the Sign-in & security link carries
    // the warn dot, whose label is part of the link's accessible name.
    const security = rail.getByRole('link', {
      name: 'Sign-in & security Two-factor is off',
      exact: true,
    });
    await expect(security).toBeVisible();
    await expect(security).toHaveAttribute('href', '/account/security');
    await expect(security.getByRole('img', { name: 'Two-factor is off' })).toBeVisible();

    // The only admin sees Delete account as Not available, with Manage users.
    const card = page.getByTestId('delete-account-card');
    await expect(card.getByText('Not available')).toBeVisible();
    await expect(card.getByRole('link', { name: /Manage users/ })).toHaveAttribute(
      'href',
      '/settings/users',
    );
    await expect(card.getByRole('button', { name: /Delete my account/ })).toHaveCount(0);

    // Old links still land somewhere sensible.
    await page.goto('/account/sessions');
    await expect(page).toHaveURL(/\/account\/devices$/);
    await page.goto('/account/two-factor');
    await expect(page).toHaveURL(/\/account\/security$/);
  });

  test('mobile app dialog opens from the account menu with both store badges', async ({ page }) => {
    await signIn(page, ADMIN.username, ADMIN.password);
    await page.goto('/account/profile');
    await page.getByRole('button', { name: 'Account menu' }).click();
    await page.getByRole('menuitem', { name: 'Mobile app' }).click();
    const dialog = page.getByRole('dialog', { name: 'bookkeeprr on your phone' });
    await expect(dialog.getByAltText('Mobile sign-in QR code')).toBeVisible();
    const badges = dialog.getByTestId('store-badges');
    await expect(badges.getByRole('link', { name: /App Store/ })).toBeVisible();
    await expect(badges.getByRole('link', { name: /Google Play/ })).toBeVisible();
    await expect(dialog.getByTestId('pair-countdown')).toHaveText(/^[45]:\d\d$/);
  });

  test('pairing dialog shows the device that signed in', async ({ page }) => {
    test.setTimeout(90_000);
    await signIn(page, ADMIN.username, ADMIN.password);
    await page.goto('/account/profile');
    const minted = page.waitForResponse(
      (r) => r.url().endsWith('/api/mobile/pair-code') && r.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Account menu' }).click();
    await page.getByRole('menuitem', { name: 'Mobile app' }).click();
    const { code } = (await (await minted).json()) as { code: string };
    const dialog = page.getByRole('dialog', { name: 'bookkeeprr on your phone' });
    await expect(dialog.getByTestId('pair-countdown')).toBeVisible();

    // The phone redeems the code with its device name.
    const ex = await page.request.post('/api/mobile/exchange', {
      data: { exchange_code: code, device_name: 'Pixel E2E' },
    });
    expect(ex.status(), await ex.text()).toBe(200);

    await expect(dialog.getByRole('status').filter({ hasText: 'Pixel E2E' })).toContainText(
      'is signed in',
      { timeout: 30_000 },
    );
  });

  test('Paired phones names the device that paired', async ({ page }) => {
    await signIn(page, ADMIN.username, ADMIN.password);
    const minted = await page.request.post('/api/mobile/pair-code');
    expect(minted.ok(), await minted.text()).toBe(true);
    const { code } = (await minted.json()) as { code: string };
    const ex = await page.request.post('/api/mobile/exchange', {
      data: { exchange_code: code, device_name: 'Pixel Rows E2E' },
    });
    expect(ex.status(), await ex.text()).toBe(200);
    await page.goto('/account/devices');
    await expect(page.getByTestId('phone-row').filter({ hasText: 'Pixel Rows E2E' })).toHaveCount(1);
  });

  test('closing the pairing dialog revokes the waiting code', async ({ page }) => {
    await signIn(page, ADMIN.username, ADMIN.password);
    await page.goto('/account/profile');
    const minted = page.waitForResponse(
      (r) => r.url().endsWith('/api/mobile/pair-code') && r.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Account menu' }).click();
    await page.getByRole('menuitem', { name: 'Mobile app' }).click();
    const { code } = (await (await minted).json()) as { code: string };
    const dialog = page.getByRole('dialog', { name: 'bookkeeprr on your phone' });
    await expect(dialog.getByTestId('pair-countdown')).toBeVisible();

    const revoked = page.waitForResponse((r) => r.url().endsWith('/api/mobile/pair-code/revoke'));
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    expect((await revoked).ok()).toBe(true);

    const ex = await page.request.post('/api/mobile/exchange', { data: { exchange_code: code } });
    expect(ex.status()).toBe(401);
  });

  test('sessions section lists the current session', async ({ page }) => {
    await signIn(page, ADMIN.username, ADMIN.password);

    // The API returns { sessions: Array<{ id, current, createdAt, lastSeenAt, userAgent, ipAddress }> }.
    const res = await page.request.get('/api/auth/sessions');
    expect(res.ok(), await res.text()).toBe(true);

    const body = (await res.json()) as {
      sessions: Array<{
        id: string;
        current: boolean;
        createdAt: string;
        lastSeenAt: string;
        userAgent: string | null;
        ipAddress: string | null;
      }>;
    };

    expect(body.sessions.length).toBeGreaterThan(0);
    // At least one session should be flagged as the current one.
    const current = body.sessions.find((s) => s.current);
    expect(current, 'expected a session marked current: true').toBeDefined();
    // The current session was created recently (within the last 60 seconds).
    const age = Date.now() - new Date(current!.createdAt).getTime();
    expect(age).toBeLessThan(60_000);
  });

  test('avatar upload: POST /api/auth/me/avatar accepts a PNG', async ({ page }) => {
    await signIn(page, ADMIN.username, ADMIN.password);

    // Minimal valid 1×1 PNG (base64-encoded).
    const PNG_1x1 = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==',
      'base64',
    );

    // POST multipart form-data to /api/auth/me/avatar.
    // The route accepts any File entry in the form — field name is arbitrary.
    const uploadRes = await page.request.post('/api/auth/me/avatar', {
      multipart: {
        file: {
          name: 'avatar.png',
          mimeType: 'image/png',
          buffer: PNG_1x1,
        },
      },
    });
    expect(uploadRes.ok(), `upload failed: ${await uploadRes.text()}`).toBe(true);

    const uploadBody = (await uploadRes.json()) as { avatarUrl: string };
    expect(typeof uploadBody.avatarUrl, 'avatarUrl should be a string').toBe('string');
    expect(uploadBody.avatarUrl).toMatch(/^\/api\/auth\/me\/avatar\/\d+(\?v=\d+)?$/);

    // Fetch the avatar back — expect 200 + image/png content-type.
    const avatarRes = await page.request.get(uploadBody.avatarUrl);
    expect(avatarRes.ok(), `avatar GET failed: ${await avatarRes.text()}`).toBe(true);
    const contentType = avatarRes.headers()['content-type'] ?? '';
    expect(contentType).toMatch(/^image\/(png|jpeg|webp)/);
  });

  test('session revoke: DELETE /api/auth/sessions/[id] removes the session', async ({
    browser,
    page,
  }) => {
    await signIn(page, ADMIN.username, ADMIN.password);

    // Open a second browser context and sign in there — creates a second session.
    const secondCtx = await browser.newContext();
    const secondPage = await secondCtx.newPage();
    await signIn(secondPage, ADMIN.username, ADMIN.password);

    // From the first context: expect 2 sessions.
    const listRes = await page.request.get('/api/auth/sessions');
    expect(listRes.ok(), `sessions GET failed: ${await listRes.text()}`).toBe(true);

    const listBody = (await listRes.json()) as {
      sessions: Array<{ id: string; current: boolean }>;
    };
    expect(
      listBody.sessions.length,
      'expected 2 sessions after second login',
    ).toBeGreaterThanOrEqual(2);

    // Identify the session that is NOT the current one.
    const otherSession = listBody.sessions.find((s) => !s.current);
    expect(otherSession, 'expected at least one non-current session').toBeDefined();
    const tokenPrefix = otherSession!.id; // The API already slices to 12 chars.

    // DELETE the other session.
    const deleteRes = await page.request.delete(`/api/auth/sessions/${tokenPrefix}`);
    expect(deleteRes.ok(), `session DELETE failed: ${await deleteRes.text()}`).toBe(true);
    const deleteBody = (await deleteRes.json()) as { ok: boolean };
    expect(deleteBody.ok).toBe(true);

    // GET sessions again — the revoked session should be gone, current still present.
    // Earlier tests in this file create their own sessions, so we assert
    // the relative delta rather than a fixed count.
    const afterRes = await page.request.get('/api/auth/sessions');
    expect(afterRes.ok()).toBe(true);
    const afterBody = (await afterRes.json()) as {
      sessions: Array<{ id: string; current: boolean }>;
    };
    expect(afterBody.sessions.length).toBe(listBody.sessions.length - 1);
    expect(afterBody.sessions.find((s) => s.id === tokenPrefix)).toBeUndefined();
    expect(afterBody.sessions.some((s) => s.current)).toBe(true);

    await secondCtx.close();
  });

  test('notifications preferences: GET + PATCH /api/auth/me/notifications round-trips', async ({
    page,
  }) => {
    await signIn(page, ADMIN.username, ADMIN.password);

    // GET current prefs.
    const getRes = await page.request.get('/api/auth/me/notifications');
    expect(getRes.ok(), `GET failed: ${await getRes.text()}`).toBe(true);

    const getBody = (await getRes.json()) as {
      prefs: {
        eventGrabSuccess: boolean;
        eventImportSuccess: boolean;
        eventFailure: boolean;
        eventUpdateAvailable: boolean;
        channel: string;
      };
    };
    expect(getBody.prefs).toBeDefined();
    expect(typeof getBody.prefs.eventGrabSuccess).toBe('boolean');
    expect(typeof getBody.prefs.eventImportSuccess).toBe('boolean');
    expect(typeof getBody.prefs.eventFailure).toBe('boolean');
    expect(typeof getBody.prefs.eventUpdateAvailable).toBe('boolean');
    expect(typeof getBody.prefs.channel).toBe('string');

    // PATCH: toggle eventUpdateAvailable (default is false → set to true).
    const originalValue = getBody.prefs.eventUpdateAvailable;
    const patchRes = await page.request.patch('/api/auth/me/notifications', {
      data: { eventUpdateAvailable: !originalValue },
    });
    expect(patchRes.ok(), `PATCH failed: ${await patchRes.text()}`).toBe(true);

    const patchBody = (await patchRes.json()) as {
      prefs: { eventUpdateAvailable: boolean };
    };
    expect(patchBody.prefs.eventUpdateAvailable).toBe(!originalValue);

    // GET again — verify the change persisted.
    const getRes2 = await page.request.get('/api/auth/me/notifications');
    expect(getRes2.ok()).toBe(true);
    const getBody2 = (await getRes2.json()) as {
      prefs: { eventUpdateAvailable: boolean };
    };
    expect(getBody2.prefs.eventUpdateAvailable).toBe(!originalValue);
  });

  test('avatar delete: DELETE /api/auth/me/avatar clears the stored avatar', async ({ page }) => {
    await signIn(page, ADMIN.username, ADMIN.password);

    // Minimal valid 1×1 PNG (base64-encoded).
    const PNG_1x1 = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==',
      'base64',
    );

    // Upload an avatar first.
    const uploadRes = await page.request.post('/api/auth/me/avatar', {
      multipart: {
        file: {
          name: 'avatar.png',
          mimeType: 'image/png',
          buffer: PNG_1x1,
        },
      },
    });
    expect(uploadRes.ok(), `upload failed: ${await uploadRes.text()}`).toBe(true);
    const uploadBody = (await uploadRes.json()) as { avatarUrl: string };
    const avatarUrl = uploadBody.avatarUrl;

    // Confirm the avatar is served before deleting.
    const beforeRes = await page.request.get(avatarUrl);
    expect(beforeRes.ok(), `avatar GET before delete failed: ${await beforeRes.text()}`).toBe(true);

    // DELETE the avatar.
    const deleteRes = await page.request.delete('/api/auth/me/avatar');
    expect(deleteRes.ok(), `avatar DELETE failed: ${await deleteRes.text()}`).toBe(true);
    const deleteBody = (await deleteRes.json()) as { ok: boolean };
    expect(deleteBody.ok).toBe(true);

    // GET the avatar after delete — expect 404 (no avatar set).
    const afterRes = await page.request.get(avatarUrl);
    expect(afterRes.status(), 'expected 404 after avatar delete').toBe(404);
  });
});

// Isolated describe block for the destructive delete-account tests.
// Uses its own fresh environment so it runs after all the above tests.
test.describe('Account deletion', () => {
  const DELETE_ADMIN = { username: 'deleteme@example.com', password: 'hunter22' };
  const MEMBER = { username: 'member', password: 'hunter22member' };

  test.beforeAll(async ({ browser }) => {
    composeDownUp();

    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await createFirstAdmin(page, DELETE_ADMIN);
    await ctx.close();
  });

  test('the only admin cannot delete their account (409)', async ({ page }) => {
    await signIn(page, DELETE_ADMIN.username, DELETE_ADMIN.password);
    const res = await page.request.delete('/api/auth/me', {
      data: { currentPassword: DELETE_ADMIN.password },
    });
    expect(res.status()).toBe(409);
    const me = (await (await page.request.get('/api/auth/me')).json()) as {
      user: { soleAdmin: boolean } | null;
    };
    expect(me.user?.soleAdmin).toBe(true);
  });

  test('delete-account: DELETE /api/auth/me with password confirmation removes a member', async ({
    page,
    browser,
  }) => {
    await signIn(page, DELETE_ADMIN.username, DELETE_ADMIN.password);
    const created = await page.request.post('/api/users', {
      data: {
        username: MEMBER.username,
        password: MEMBER.password,
        role: 'user',
        mustChangePassword: false,
      },
    });
    expect(created.ok(), await created.text()).toBe(true);

    const ctx = await browser.newContext();
    const memberPage = await ctx.newPage();
    await signIn(memberPage, MEMBER.username, MEMBER.password);

    const meBefore = await memberPage.request.get('/api/auth/me');
    const meBeforeBody = (await meBefore.json()) as { user: { username: string } | null };
    expect(meBeforeBody.user!.username).toBe(MEMBER.username);

    const deleteRes = await memberPage.request.delete('/api/auth/me', {
      data: { currentPassword: MEMBER.password },
    });
    expect(deleteRes.ok(), `delete-account failed: ${await deleteRes.text()}`).toBe(true);
    const deleteBody = (await deleteRes.json()) as { ok: boolean };
    expect(deleteBody.ok).toBe(true);

    // GET /api/auth/me afterward - session is cleared, expect { user: null }.
    const meAfter = await memberPage.request.get('/api/auth/me');
    if (meAfter.status() === 200) {
      const meAfterBody = (await meAfter.json()) as { user: unknown };
      expect(meAfterBody.user, 'user should be null after account deletion').toBeNull();
    } else {
      expect(meAfter.status()).toBe(401);
    }
    await ctx.close();
  });
});
