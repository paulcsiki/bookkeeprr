import { describe, it, expect } from 'vitest';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

describe('downloads client + client_ref migration', () => {
  it('backfills client_ref from qbt_hash and drops qbt_hash', () => {
    const dir = mkdtempSync(join(tmpdir(), 'bk-dl-client-ref-'));
    const sqlite = new Database(join(dir, 'bookkeeprr.db'));
    try {
      const db = drizzle(sqlite);

      // Stage a copy of the migrations folder truncated at 0040.
      const upTo40 = join(dir, 'drizzle-0040');
      cpSync('./drizzle', upTo40, { recursive: true });
      const journalPath = join(upTo40, 'meta', '_journal.json');
      const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as {
        entries: { idx: number }[];
      };
      journal.entries = journal.entries.filter((e) => e.idx <= 40);
      writeFileSync(journalPath, JSON.stringify(journal));
      migrate(db, { migrationsFolder: upTo40 });

      const now = Date.now();
      // Skip building parent rows (series/indexer/release); the seed only
      // needs a downloads row. Table rebuilds in migrations also want FKs off.
      sqlite.pragma('foreign_keys = OFF');
      sqlite.exec(`
        INSERT INTO downloads (release_id, qbt_hash, status, added_at)
        VALUES (1, 'abc', 'queued', ${now});
      `);

      migrate(db, { migrationsFolder: './drizzle' });

      const row = sqlite.prepare(`SELECT * FROM downloads`).get() as Record<string, unknown>;
      expect(row.client).toBe('qbittorrent');
      expect(row.client_ref).toBe('abc');
      expect(row.progress).toBeNull();

      const cols = sqlite.prepare(`PRAGMA table_info(downloads)`).all() as { name: string }[];
      expect(cols.map((c) => c.name)).not.toContain('qbt_hash');

      const ins = (client: string, ref: string) =>
        sqlite
          .prepare(
            `INSERT INTO downloads (release_id, client, client_ref, status, added_at) VALUES (1, ?, ?, 'queued', ?)`,
          )
          .run(client, ref, now);
      expect(() => ins('qbittorrent', 'abc')).toThrow();
      expect(() => ins('suwayomi', 'abc')).not.toThrow();
    } finally {
      sqlite.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
