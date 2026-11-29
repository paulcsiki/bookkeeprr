/**
 * Discover + Suwayomi e2e against the mock-suwayomi compose service: configure
 * the server and a preferred source, browse a source's Popular row, search,
 * open a result (chapter count), add it through the match step, and check the
 * series page shows the link. A non-admin never sees Suwayomi as a provider.
 */
import { test, expect, type Page } from '@playwright/test';
import { composeDownUp } from './fixtures/compose';
import { createFirstAdmin, signIn } from './helpers/auth';

test.describe.configure({ mode: 'serial', timeout: 240_000 });

const ADMIN = { username: 'admin', password: 'hunter22' };
const MEMBER = { username: 'reader', password: 'readerpwd123' };
const SUWAYOMI_URL = 'http://mock-suwayomi:4567';
const TITLE = 'Mock Quest Saga';

async function pickSuwayomiSource(page: Page): Promise<void> {
  await page.goto('/discover');
  await page.getByRole('combobox', { name: 'Provider' }).click();
  await page.getByRole('option', { name: 'Suwayomi', exact: true }).click();
  await page.getByRole('button', { name: /^Suwayomi source:/ }).click();
  await page.getByRole('button', { name: /Mock Source/ }).click();
}

test.beforeAll(async ({ browser }) => {
  composeDownUp();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await createFirstAdmin(page, ADMIN);
  await ctx.close();
});

test('admin configures Suwayomi with one preferred source', async ({ page }) => {
  await signIn(page, ADMIN.username, ADMIN.password);
  await page.goto('/settings/download-clients');
  await page.locator('#suwayomi-enabled').click();
  await page.locator('#suwayomi-url').fill(SUWAYOMI_URL);
  await page.locator('#suwayomi').getByRole('button', { name: 'Test connection' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Connected: Suwayomi' })).toBeVisible({
    timeout: 30_000,
  });
  await page
    .locator('#suwayomi')
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible({ timeout: 10_000 });

  await page.getByRole('button', { name: 'Refresh sources' }).click();
  await page.getByRole('checkbox', { name: 'Use Mock Source' }).click();
  await page
    .locator('#suwayomi')
    .getByRole('button', { name: 'Save changes', exact: true })
    .click();
  await expect(page.getByText('Saved', { exact: true }).first()).toBeVisible({ timeout: 10_000 });

  await page.reload();
  await expect(page.getByRole('checkbox', { name: 'Use Mock Source' })).toBeChecked({
    timeout: 15_000,
  });
});

test('browse, search, add from a Suwayomi source and see the link', async ({ page }) => {
  await signIn(page, ADMIN.username, ADMIN.password);
  await pickSuwayomiSource(page);

  // Popular row for the chosen source.
  await expect(page.getByText('Popular', { exact: true }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(TITLE).first()).toBeVisible({ timeout: 30_000 });

  // Search.
  await page.getByPlaceholder(/^Search /).fill('mock quest');
  await page.getByPlaceholder(/^Search /).press('Enter');
  const tile = page.getByRole('button').filter({ hasText: TITLE }).first();
  await expect(tile).toBeVisible({ timeout: 30_000 });

  // Detail dialog shows the chapter count from the source.
  await tile.click();
  const dialog = page.getByRole('dialog').filter({ hasText: TITLE });
  await expect(dialog.getByText('12 chapters', { exact: true })).toBeVisible({ timeout: 30_000 });

  // Add -> match step -> no match -> configure sheet -> Add.
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('radio', { name: "No match - use the source's details" }).click({
    timeout: 60_000,
  });
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Add', exact: true }).last().click();
  await expect(page.getByText(`Added and linked "${TITLE}"`)).toBeVisible({ timeout: 30_000 });

  // The series page shows the Suwayomi card as linked.
  const list = await page.request.get('/api/series');
  expect(list.ok()).toBe(true);
  const { rows } = (await list.json()) as {
    rows: { id: number; titleEnglish: string | null; titleRomaji: string | null }[];
  };
  const added = rows.find((s) => (s.titleEnglish ?? s.titleRomaji) === TITLE);
  expect(added, 'series was created').toBeDefined();
  await page.goto(`/library/${added!.id}`);
  // Linked state: the Linked pill, the linked manga's title and its source.
  const card = page.getByTestId('suwayomi-link-card');
  await expect(card.getByText('Linked', { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(card.getByTitle(TITLE, { exact: true })).toHaveText(TITLE);
  await expect(card.getByText(/^Mock Source · \d+ ch$/)).toBeVisible();
  await expect(card.getByRole('button', { name: 'Unlink' })).toBeVisible();
  await expect(card.getByText(/Not linked/)).toHaveCount(0);
});

test('a non-admin does not see Suwayomi in the provider picker', async ({ browser, page }) => {
  await signIn(page, ADMIN.username, ADMIN.password);
  const created = await page.request.post('/api/users', {
    data: { ...MEMBER, role: 'user', mustChangePassword: false },
  });
  expect(created.ok(), await created.text()).toBe(true);

  const ctx = await browser.newContext();
  const memberPage = await ctx.newPage();
  await signIn(memberPage, MEMBER.username, MEMBER.password);
  await memberPage.goto('/discover');
  await memberPage.getByRole('combobox', { name: 'Provider' }).click();
  await expect(memberPage.getByRole('option', { name: 'All providers' })).toBeVisible();
  await expect(memberPage.getByRole('option', { name: 'Suwayomi', exact: true })).toHaveCount(0);
  await ctx.close();
});
