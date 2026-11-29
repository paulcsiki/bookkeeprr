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

describe('future_floor backfill', () => {
  it('sets floors for existing future series from the migration SQL', () => {
    const sqlite = new Database(join(tmp, 't.db'));
    migrate(drizzle(sqlite), { migrationsFolder: './drizzle' });
    sqlite.exec(`INSERT INTO quality_profiles (name, preferred_groups_json, preferred_languages_json)
      VALUES ('default', '[]', '["en"]')`);
    const now = Date.now();
    const ins = (id: number, mon: string, gran: string, total: number | null) =>
      sqlite.exec(`INSERT INTO series (id, status, root_path, quality_profile_id, added_at, updated_at,
        monitoring, granularity, total_volumes) VALUES (${id}, 'releasing', '/x${id}', 1, ${now}, ${now},
        '${mon}', '${gran}', ${total ?? 'NULL'})`);
    ins(1, 'future', 'volume', null); // 12 volumes
    ins(2, 'future', 'volume', null); // nothing known
    ins(3, 'future', 'volume', 9); // total only
    ins(4, 'future', 'volume', null); // owned 14 > known 12
    ins(5, 'all', 'volume', null); // untouched
    ins(6, 'future', 'chapter', null); // chapters to 10.5
    for (const [sid, n] of [[1, 12], [4, 12], [5, 3]] as const)
      for (let i = 1; i <= n; i++)
        sqlite.exec(`INSERT INTO volumes (series_id, number, metadata_json) VALUES (${sid}, ${i}, '{}')`);
    sqlite.exec(`INSERT INTO volumes (series_id, number, metadata_json) VALUES (4, 14, '{}')`);
    const v14 = (sqlite.prepare(`SELECT id FROM volumes WHERE series_id = 4 AND number = 14`).get() as { id: number }).id;
    sqlite.exec(`INSERT INTO library_files (series_id, volume_id, path, size_bytes, imported_at) VALUES (4, ${v14}, '/f', 1, ${now})`);
    for (const n of [1, 2, 10.5])
      sqlite.exec(`INSERT INTO chapters (series_id, number_text, number_sort) VALUES (6, '${n}', ${n})`);

    // Re-run the backfill statements (the migration already ran on empty tables).
    const file = readFileSync('./drizzle/0052_future_floor.sql', 'utf8');
    const backfill = file.split('--> statement-breakpoint').slice(1);
    expect(backfill.length).toBeGreaterThan(0);
    for (const stmt of backfill) sqlite.exec(stmt);

    const floor = (id: number) =>
      (sqlite.prepare(`SELECT future_floor f FROM series WHERE id = ?`).get(id) as { f: number | null }).f;
    expect(floor(1)).toBe(12);
    expect(floor(2)).toBeNull();
    expect(floor(3)).toBe(9);
    expect(floor(4)).toBe(14);
    expect(floor(5)).toBeNull();
    expect(floor(6)).toBe(10.5);
    sqlite.close();
  });
});
