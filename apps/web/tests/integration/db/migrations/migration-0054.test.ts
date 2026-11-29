import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'bk-mig-'));
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

describe('up_next_placeholder backfill', () => {
  it('marks existing up-next placeholder rows, and only those', () => {
    const sqlite = new Database(join(tmp, 't.db'));
    migrate(drizzle(sqlite), { migrationsFolder: './drizzle' });
    sqlite.exec(`INSERT INTO quality_profiles (name, preferred_groups_json, preferred_languages_json)
      VALUES ('default', '[]', '["en"]')`);
    const now = Date.now();
    sqlite.exec(`INSERT INTO users (id, username, password_hash, role, must_change_password,
      created_at, updated_at) VALUES (1, 'u', 'x', 'admin', 0, ${now}, ${now})`);
    sqlite.exec(`INSERT INTO series (id, status, root_path, quality_profile_id, added_at, updated_at)
      VALUES (1, 'releasing', '/x', 1, ${now}, ${now})`);
    const row = (key: string, position: number, locator: string, deviceName: string | null) =>
      sqlite.exec(`INSERT INTO reading_progress (user_id, readable_key, series_id, content_type,
        position, locator_json, finished, device_name, created_at, updated_at)
        VALUES (1, '${key}', 1, 'manga', ${position}, '${locator}', 0,
        ${deviceName === null ? 'NULL' : `'${deviceName}'`}, ${now}, ${now})`);
    row('page:file:1', 0.0001, 'null', null); // what queue-next writes
    row('page:file:2', 0.0001, '{"page":1}', null); // real reading at the very start
    row('page:file:3', 0.4, 'null', null); // real reading
    row('page:file:4', 0.0001, 'null', 'your iPhone'); // a device wrote it

    // Re-run the backfill statements (the migration already ran on empty tables).
    const file = readFileSync('./drizzle/0054_reading_progress_up_next_placeholder.sql', 'utf8');
    const backfill = file.split('--> statement-breakpoint').slice(1);
    expect(backfill.length).toBeGreaterThan(0);
    for (const stmt of backfill) sqlite.exec(stmt);

    const marked = (key: string) =>
      (
        sqlite
          .prepare(`SELECT up_next_placeholder m FROM reading_progress WHERE readable_key = ?`)
          .get(key) as { m: number }
      ).m;
    expect(marked('page:file:1')).toBe(1);
    expect(marked('page:file:2')).toBe(0);
    expect(marked('page:file:3')).toBe(0);
    expect(marked('page:file:4')).toBe(0);
    sqlite.close();
  });
});
