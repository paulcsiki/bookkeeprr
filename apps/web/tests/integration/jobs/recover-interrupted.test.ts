import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { eq } from 'drizzle-orm';
import { closeDb, getDb } from '@/server/db/client.js';
import { jobs } from '@/server/db/schema.js';
import { claimNextJob, enqueueJob, getJob, hasPendingImportFor } from '@/server/db/jobs.js';
import { recoverInterruptedJobsAtStartup } from '@/server/jobs/scheduler.js';

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'bk-recover-'));
  process.env.BOOKKEEPRR_DB_PATH = join(tmp, 'test.db');
  migrate(getDb(), { migrationsFolder: './drizzle' });
});
afterEach(() => {
  closeDb();
  rmSync(tmp, { recursive: true, force: true });
});

const entry = (kind: string, maxAttempts: number) => ({
  cronExpression: '* * * * *',
  descriptor: { kind, handler: async () => null, retryPolicy: { maxAttempts }, timeoutMs: 1000 },
});

describe('recoverInterruptedJobsAtStartup', () => {
  it('requeues an import left running by a previous process', async () => {
    const id = await enqueueJob('import', { downloadId: 42 });
    const claimed = await claimNextJob('import');
    expect(claimed?.status).toBe('running');
    await getDb()
      .update(jobs)
      .set({ startedAt: new Date(Date.now() - 60_000) })
      .where(eq(jobs.id, id));

    const res = await recoverInterruptedJobsAtStartup([entry('import', 3)], new Date());
    expect(res).toEqual({ requeued: 1, interrupted: 0 });
    const row = await getJob(id);
    expect(row?.status).toBe('pending');
    expect(row?.startedAt).toBeNull();
    // Claimable again, so the download can finish importing.
    expect((await claimNextJob('import'))?.id).toBe(id);
    expect(await hasPendingImportFor(42)).toBe(true);
  });

  it('marks a job interrupted when its attempts are used up', async () => {
    const id = await enqueueJob('library_scan', {});
    await claimNextJob('library_scan');
    await getDb()
      .update(jobs)
      .set({ startedAt: new Date(Date.now() - 60_000) })
      .where(eq(jobs.id, id));

    const res = await recoverInterruptedJobsAtStartup([entry('library_scan', 1)], new Date());
    expect(res).toEqual({ requeued: 0, interrupted: 1 });
    expect((await getJob(id))?.status).toBe('interrupted');
  });

  it('leaves jobs claimed after boot alone', async () => {
    const bootedAt = new Date(Date.now() - 10_000);
    const id = await enqueueJob('import', { downloadId: 7 });
    await claimNextJob('import');
    const res = await recoverInterruptedJobsAtStartup([entry('import', 3)], bootedAt);
    expect(res).toEqual({ requeued: 0, interrupted: 0 });
    expect((await getJob(id))?.status).toBe('running');
  });
});
