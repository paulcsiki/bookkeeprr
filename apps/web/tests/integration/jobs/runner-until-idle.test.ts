import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { closeDb, getDb } from '@/server/db/client';
import { eq } from 'drizzle-orm';
import { jobs } from '@/server/db/schema';
import { enqueueJob, countJobsByStatus } from '@/server/db/jobs';
import { runUntilIdle } from '@/server/jobs/runner';

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'bk-rui-'));
  process.env.BOOKKEEPRR_DB_PATH = join(tmp, 'test.db');
  migrate(getDb(), { migrationsFolder: './drizzle' });
});
afterEach(() => {
  closeDb();
  rmSync(tmp, { recursive: true, force: true });
});

describe('runner.runUntilIdle', () => {
  it('drains all pending jobs of a kind', async () => {
    await enqueueJob('drain', { n: 1 });
    await enqueueJob('drain', { n: 2 });
    await enqueueJob('drain', { n: 3 });
    let invocations = 0;
    const count = await runUntilIdle({
      kind: 'drain',
      handler: async () => {
        invocations++;
        return null;
      },
      retryPolicy: { maxAttempts: 1 },
      timeoutMs: 5000,
    });
    expect(count).toBe(3);
    expect(invocations).toBe(3);
    const counts = await countJobsByStatus('drain');
    expect(counts.completed).toBe(3);
  });

  it('returns 0 when no jobs pending', async () => {
    const count = await runUntilIdle({
      kind: 'drain',
      handler: async () => null,
      retryPolicy: { maxAttempts: 1 },
      timeoutMs: 5000,
    });
    expect(count).toBe(0);
  });
});

describe('runner single-flight and timeouts', () => {
  it('never runs two drains of one kind at once, and still picks up late jobs', async () => {
    await enqueueJob('solo', { n: 1 });
    await enqueueJob('solo', { n: 2 });
    let active = 0;
    let maxActive = 0;
    let invocations = 0;
    const d = {
      kind: 'solo',
      handler: async () => {
        active++;
        maxActive = Math.max(maxActive, active);
        invocations++;
        await new Promise((r) => setTimeout(r, 20));
        active--;
        return null;
      },
      retryPolicy: { maxAttempts: 1 },
      timeoutMs: 5000,
    };
    const first = runUntilIdle(d);
    const second = await runUntilIdle(d); // overlaps: returns at once
    expect(second).toBe(0);
    await enqueueJob('solo', { n: 3 });
    await first;
    expect(maxActive).toBe(1);
    expect(invocations).toBe(3);
  });

  it('a job that finishes after its timeout is recorded as completed, not requeued', async () => {
    const { runOnce } = await import('@/server/jobs/runner');
    await enqueueJob('lagging', {});
    let runs = 0;
    await runOnce({
      kind: 'lagging',
      handler: () => {
        runs++;
        return new Promise((resolve) => setTimeout(() => resolve('done'), 150));
      },
      retryPolicy: { maxAttempts: 3 },
      timeoutMs: 20,
    });
    expect((await countJobsByStatus('lagging')).running).toBe(1);
    expect((await countJobsByStatus('lagging')).pending).toBe(0);
    await new Promise((r) => setTimeout(r, 300));
    const after = await countJobsByStatus('lagging');
    expect(after.completed).toBe(1);
    expect(after.pending).toBe(0);
    expect(runs).toBe(1);
  });

  it('a job that finishes after its timeout on its last attempt ends completed, not failed', async () => {
    const { runOnce } = await import('@/server/jobs/runner');
    await enqueueJob('lagging-last', {});
    await runOnce({
      kind: 'lagging-last',
      handler: () => new Promise((resolve) => setTimeout(() => resolve('done'), 100)),
      retryPolicy: { maxAttempts: 1 },
      timeoutMs: 20,
    });
    expect((await countJobsByStatus('lagging-last')).failed).toBe(1);
    await new Promise((r) => setTimeout(r, 250));
    const after = await countJobsByStatus('lagging-last');
    expect(after.completed).toBe(1);
    expect(after.failed).toBe(0);
  });

  it('a handler that fails after its timeout records its own error', async () => {
    const { runOnce } = await import('@/server/jobs/runner');
    await enqueueJob('lagging-fail', {});
    await runOnce({
      kind: 'lagging-fail',
      handler: () =>
        new Promise((_, reject) => setTimeout(() => reject(new Error('disk is full')), 100)),
      retryPolicy: { maxAttempts: 1 },
      timeoutMs: 20,
    });
    await new Promise((r) => setTimeout(r, 250));
    const [row] = await getDb().select().from(jobs).where(eq(jobs.kind, 'lagging-fail'));
    expect(row!.status).toBe('failed');
    expect(row!.error).toBe('disk is full');
  });

  it('a handler that never settles stops pinning the job, and is not run twice at once', async () => {
    const { runOnce, runJobById } = await import('@/server/jobs/runner');
    const id = await enqueueJob('hung', {});
    let runs = 0;
    const d = {
      kind: 'hung',
      handler: () => {
        runs++;
        return new Promise<never>(() => {});
      },
      retryPolicy: { maxAttempts: 3 },
      timeoutMs: 20,
    };
    await runOnce(d);
    expect((await countJobsByStatus('hung')).running).toBe(1);
    await new Promise((r) => setTimeout(r, 200)); // past 3x the timeout
    const mid = await countJobsByStatus('hung');
    expect(mid.running).toBe(0);
    expect(mid.pending).toBe(1);
    // A retry is handed back instead of starting a second copy of the handler.
    await runJobById(d, Number(id));
    expect(runs).toBe(1);
    expect((await countJobsByStatus('hung')).pending).toBe(1);
  });
});
