import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { getDb } from '@/server/db/client';
import { jobs } from '@/server/db/schema';
import { enqueueJob } from '@/server/db/jobs';
import { runJobById } from '@/server/jobs/runner';
import type { JobKindDescriptor } from '@/server/jobs/types';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => h.cleanup());

const ran: number[] = [];
const descriptor: JobKindDescriptor<{ n: number }, { n: number }> = {
  kind: 'test_kick',
  retryPolicy: { maxAttempts: 1 },
  timeoutMs: 5_000,
  handler: async (p) => {
    ran.push(p.n);
    return p;
  },
};

async function statusOf(id: number): Promise<string | undefined> {
  return (await getDb().select().from(jobs).where(eq(jobs.id, id)))[0]?.status;
}

describe('runJobById', () => {
  it('runs only the given job and leaves other pending jobs of the kind alone', async () => {
    ran.length = 0;
    const older = await enqueueJob('test_kick', { n: 1 });
    const mine = await enqueueJob('test_kick', { n: 2 });
    expect(await runJobById(descriptor, mine)).toBe('ran');
    expect(ran).toEqual([2]);
    expect(await statusOf(mine)).toBe('completed');
    expect(await statusOf(older)).toBe('pending');
    // Already claimed: a second kick does nothing.
    expect(await runJobById(descriptor, mine)).toBe('idle');
    expect(ran).toEqual([2]);
  });
});
