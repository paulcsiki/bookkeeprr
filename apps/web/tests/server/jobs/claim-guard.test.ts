import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../../integration/helpers/seed';
import {
  claimNextJob,
  enqueueJob,
  getJob,
  recordJobError,
  recordJobResult,
} from '@/server/db/jobs';
import { getDb } from '@/server/db/client';
import { jobs } from '@/server/db/schema';
import { eq } from 'drizzle-orm';
import { runOnce } from '@/server/jobs/runner';

const policy = { maxAttempts: 3 };

describe('job records and claims', () => {
  let h: SeedHandle;
  beforeEach(async () => {
    h = await seedDb({ skipDefaultSeries: true });
  });
  afterEach(() => h.cleanup());

  async function handBack(id: number): Promise<void> {
    await getDb()
      .update(jobs)
      .set({ status: 'pending', startedAt: null, scheduledFor: new Date() })
      .where(eq(jobs.id, id));
  }

  it('a stale claim result is discarded once another claim runs the job', async () => {
    const id = await enqueueJob('t', {});
    const first = (await claimNextJob('t'))!;
    await handBack(id);
    const second = (await claimNextJob('t'))!;
    expect(second.attempt).toBe(first.attempt + 1);
    await recordJobResult(id, 'late', first.attempt);
    expect((await getJob(id))!.status).toBe('running');
    await recordJobError(id, 'late failure', policy, first.attempt);
    expect((await getJob(id))!.status).toBe('running');
    await recordJobResult(id, 'real', second.attempt);
    expect((await getJob(id))!.status).toBe('completed');
  });

  it('a late result never overwrites a finished row', async () => {
    const id = await enqueueJob('t', {});
    const c = (await claimNextJob('t'))!;
    await recordJobResult(id, 'one', c.attempt);
    await recordJobResult(id, 'two', c.attempt);
    await recordJobError(id, 'boom', policy, c.attempt);
    const row = (await getJob(id))!;
    expect(row.status).toBe('completed');
    expect(row.resultJson).toBe('"one"');
  });

  it('a late success still replaces a failure recorded by its own claim', async () => {
    const id = await enqueueJob('t', {});
    const c = (await claimNextJob('t'))!;
    await recordJobError(id, 'timed out', { maxAttempts: 1 }, c.attempt);
    expect((await getJob(id))!.status).toBe('failed');
    await recordJobResult(id, 'ok', c.attempt);
    expect((await getJob(id))!.status).toBe('completed');
  });

  it('a late outcome whose first write fails is retried, not left running', async () => {
    const id = await enqueueJob('t', {});
    let release!: (v: string) => void;
    const done = new Promise<string>((r) => (release = r));
    const descriptor = {
      kind: 't',
      timeoutMs: 20,
      retryPolicy: policy,
      handler: () => done,
    };
    await runOnce(descriptor as never);
    expect((await getJob(id))!.status).toBe('running');
    // Make the next write throw once by locking the table via a failing trigger.
    const sqlite = getDb().$client;
    sqlite.exec(
      `CREATE TRIGGER fail_once BEFORE UPDATE ON jobs BEGIN SELECT RAISE(ABORT, 'busy'); END`,
    );
    release('ok');
    await new Promise((r) => setTimeout(r, 100));
    sqlite.exec('DROP TRIGGER fail_once');
    await new Promise((r) => setTimeout(r, 800));
    expect((await getJob(id))!.status).toBe('completed');
  });
});
