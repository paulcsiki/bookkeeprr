import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));
const actor = vi.hoisted(() => ({ current: null as { userId: number; role: string } | null }));
vi.mock('@/server/auth/get-actor', () => ({ getActor: async () => actor.current }));

import SettingsPage from '@/app/(app)/settings/page';
import {
  NON_ADMIN_SETTINGS_HOME,
  SETTINGS_NAV,
  activeSettingsHref,
  settingsHomeFor,
  visibleSettingsNav,
} from '@/components/shell/settings-nav';

const SETTINGS_DIR = path.resolve(__dirname, '../../../src/app/(app)/settings');

function pageFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) return pageFiles(p);
    return name === 'page.tsx' ? [p] : [];
  });
}

describe('settings home per role', () => {
  beforeEach(() => {
    actor.current = null;
  });

  it('sends admins to the first settings page', async () => {
    actor.current = { userId: 1, role: 'admin' };
    await expect(SettingsPage()).rejects.toThrow('REDIRECT:/settings/storage');
  });

  it('sends other users to the first page they may see, never an admin-only page', async () => {
    actor.current = { userId: 2, role: 'user' };
    await expect(SettingsPage()).rejects.toThrow(`REDIRECT:${NON_ADMIN_SETTINGS_HOME}`);
    expect(NON_ADMIN_SETTINGS_HOME).toBe('/settings/naming');
    const item = SETTINGS_NAV.flatMap((g) => g.items).find(
      (i) => i.href === NON_ADMIN_SETTINGS_HOME,
    );
    expect(item?.adminOnly).toBeFalsy();
  });

  it('sends signed-out viewers to login', async () => {
    await expect(SettingsPage()).rejects.toThrow('REDIRECT:/login?next=/settings');
  });

  it('falls back to / when a role can see no settings page', () => {
    expect(settingsHomeFor(false, [])).toBe('/');
  });

  it('hides every page the server keeps admin-only from other users', () => {
    const visible = visibleSettingsNav(false).flatMap((g) => g.items.map((i) => i.href));
    for (const href of [
      '/settings/storage',
      '/settings/indexers',
      '/settings/matching',
      '/settings/auth',
      '/settings/users',
      '/settings/api',
      '/settings/updates',
      '/settings/housekeeping',
      '/settings/audit',
      '/settings/logs',
      '/settings/suwayomi/links',
      '/settings/metadata',
      '/settings/notifications',
      '/settings/library/scan',
    ]) {
      expect(visible).not.toContain(href);
    }
    expect(visible).toContain('/settings/naming');
  });

  it('shows members exactly the pages whose reads the server allows them', () => {
    // Audit: every other page's data is admin-only. These are read-only for
    // members (their writes are admin-only). Metadata sources, Notifications
    // and Import from disk are admin-only pages: members never see them.
    const visible = visibleSettingsNav(false).flatMap((g) => g.items.map((i) => i.href));
    expect(visible).toEqual([
      '/settings/naming',
      '/settings/library-sync',
      '/settings/download-clients',
    ]);
  });

  it('every page under an admin-only item sends members away safely', () => {
    const offenders: string[] = [];
    for (const file of pageFiles(SETTINGS_DIR)) {
      const rel = path.relative(SETTINGS_DIR, path.dirname(file));
      const route = rel === '' ? '/settings' : `/settings/${rel}`;
      const href = activeSettingsHref(route);
      const item = SETTINGS_NAV.flatMap((g) => g.items).find((i) => i.href === href);
      if (!item?.adminOnly) continue;
      const src = readFileSync(file, 'utf8');
      // A moved page that only forwards to another settings page is fine: the
      // target does its own check.
      const forwards = /redirect\('\/settings\/[^']+'\)/.test(src) && !src.includes('await ');
      if (!forwards && !src.includes('redirect(NON_ADMIN_SETTINGS_HOME)')) offenders.push(route);
    }
    expect(offenders).toEqual([]);
  });

  it('admin-only pages never bounce other users back to /settings (redirect loop)', () => {
    const offenders: string[] = [];
    for (const file of pageFiles(SETTINGS_DIR)) {
      const src = readFileSync(file, 'utf8');
      for (const line of src.split('\n')) {
        if (/role\s*!==\s*'admin'/.test(line) && !line.includes('NON_ADMIN_SETTINGS_HOME')) {
          offenders.push(`${path.relative(SETTINGS_DIR, file)}: ${line.trim()}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
