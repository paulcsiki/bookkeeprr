import { test, expect } from '@playwright/test';
import { composeDownUp } from './fixtures/compose';
import { createFirstAdmin, signIn } from './helpers/auth';
import { seedFutureSeries, seedVolumeDates } from './helpers/acquisition-seed';

test.describe.configure({ timeout: 180_000 });

const ADMIN = { username: 'admin', password: 'hunter22' };

test.beforeAll(async ({ browser }) => {
  composeDownUp();

  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await createFirstAdmin(page, ADMIN);
  await ctx.close();
});

test.describe('Calendar page', () => {
  test('/calendar page renders the month grid', async ({ page }) => {
    await signIn(page, ADMIN.username, ADMIN.password);
    await page.goto('/calendar');

    // The CalendarPage renders a PageHeader with title="Calendar".
    await expect(page.getByRole('heading', { name: /^Calendar$/i })).toBeVisible();

    // The MonthGrid renders a DOW bar with Sun/Mon/Tue/Wed/Thu/Fri/Sat abbreviations.
    // DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] in calendar/lib.ts.
    await expect(page.getByText(/^Mon$/i).first()).toBeVisible();
    await expect(page.getByText(/^Sun$/i).first()).toBeVisible();

    // The month heading (e.g. "May 2026") is rendered in the grid header as an h2.
    // Use a tolerant regex: any 4-digit year preceded by a month name.
    await expect(
      page.getByRole('heading', {
        name: /\b(January|February|March|April|May|June|July|August|September|October|November|December)\b.+\d{4}/i,
      }),
    ).toBeVisible();
  });

  test('Subscribe shows the feed link and makes a new one only after confirming', async ({
    page,
  }) => {
    await signIn(page, ADMIN.username, ADMIN.password);
    await page.goto('/calendar');

    const firstFeed = page.waitForResponse(
      (r) => r.url().endsWith('/api/calendar/feed') && r.request().method() === 'GET',
    );
    await page.getByRole('button', { name: 'Subscribe' }).click();
    const first = (await (await firstFeed).json()) as { token: string; webcalUrl: string };

    const dialog = page.getByRole('dialog');
    await expect(dialog.getByTestId('cal-subscribe-url')).toContainText(
      '/api/calendar/feed.ics?token=',
    );
    await expect(dialog.getByTestId('cal-subscribe-url')).not.toContainText(first.token);
    await expect(dialog.getByRole('link', { name: /Open in calendar app/ })).toHaveAttribute(
      'href',
      first.webcalUrl,
    );

    // The confirmation warns first; Cancel leaves the link alone.
    await dialog.getByRole('button', { name: 'Make a new link' }).click();
    await expect(
      dialog.getByText(/stops working in every calendar subscribed to it/),
    ).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog.getByText(/stops working in every calendar subscribed to it/)).toBeHidden();

    const rotated = page.waitForResponse(
      (r) => r.url().endsWith('/api/calendar/feed') && r.request().method() === 'POST',
    );
    await dialog.getByRole('button', { name: 'Make a new link' }).click();
    await dialog.getByRole('button', { name: 'Make a new link' }).click();
    const next = (await (await rotated).json()) as { token: string; webcalUrl: string };
    expect(next.token).not.toBe(first.token);
    await expect(dialog.getByRole('link', { name: /Open in calendar app/ })).toHaveAttribute(
      'href',
      next.webcalUrl,
    );

    // The old link no longer serves the feed; the new one does.
    const oldIcs = await page.request.get(`/api/calendar/feed.ics?token=${first.token}`);
    expect(oldIcs.ok()).toBe(false);
    const newIcs = await page.request.get(`/api/calendar/feed.ics?token=${next.token}`);
    expect(newIcs.ok()).toBe(true);
  });

  test('a Future only series mutes entries at or before its start', async ({ page }) => {
    // Floor is 3: volume 3 is before the start (not a target), volume 4 is new.
    const { seriesId } = seedFutureSeries('Floor Calendar Series');
    const now = new Date();
    const ym = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
    seedVolumeDates(seriesId, { 3: `${ym}-10`, 4: `${ym}-12` });

    await signIn(page, ADMIN.username, ADMIN.password);

    // API: both fields reported.
    const res = await page.request.get(`/api/calendar?from=${ym}-01&to=${ym}-28`);
    expect(res.ok(), await res.text()).toBe(true);
    const body = (await res.json()) as {
      entries: Array<{
        volumeNumber: number | null;
        futureFloor: number | null;
        preFloor: boolean;
      }>;
    };
    const v3 = body.entries.find((e) => e.volumeNumber === 3);
    const v4 = body.entries.find((e) => e.volumeNumber === 4);
    expect(v3).toMatchObject({ futureFloor: 3, preFloor: true });
    expect(v4).toMatchObject({ futureFloor: 3, preFloor: false });

    // Month grid: the pre-floor chip is muted with the explanatory title.
    await page.goto('/calendar');
    const chips = page.locator('[data-unmonitored]');
    await expect(chips.first()).toHaveAttribute('title', 'Before the Future only start');
    await expect(chips).toHaveCount(1);

    // Day view: pre-floor day explains it, the new-volume day does not.
    await page.goto(`/calendar/${ym}-10`);
    await expect(
      page.getByText('Not a target (before the Future only start)').filter({ visible: true }),
    ).toBeVisible();
    await page.goto(`/calendar/${ym}-12`);
    await expect(page.getByText('Vol. 4').filter({ visible: true })).toBeVisible();
    await expect(page.getByText('Not a target (before the Future only start)')).toHaveCount(0);
  });
});
