import { claimJobById, claimNextJob, recordJobError, recordJobResult } from '../db/jobs';
import type { JobRow } from '../db/schema';
import type { JobKindDescriptor } from './types';

export type RunOnceResult = 'ran' | 'idle';

export async function runOnce<P, R>(descriptor: JobKindDescriptor<P, R>): Promise<RunOnceResult> {
  const claimed = await claimNextJob(descriptor.kind);
  if (!claimed) return 'idle';
  return runClaimed(descriptor, claimed);
}

/**
 * Run one specific job now (e.g. the one a route just enqueued) without
 * draining the rest of its kind. 'idle' when it is no longer pending.
 */
export async function runJobById<P, R>(
  descriptor: JobKindDescriptor<P, R>,
  id: number,
): Promise<RunOnceResult> {
  const claimed = await claimJobById(descriptor.kind, id);
  if (!claimed) return 'idle';
  return runClaimed(descriptor, claimed);
}

/**
 * A handler that has not settled by `timeoutMs * STUCK_CEILING_FACTOR` is
 * treated as stuck: its job goes back to the queue (or fails) per the retry
 * policy instead of staying `running` until a restart.
 */
export const STUCK_CEILING_FACTOR = 3;

/**
 * Jobs whose handler timed out and has not settled yet. Handlers cannot be
 * cancelled, so a retry of such a job is not started next to the old call: a
 * claim of one of these ids is handed straight back to the queue (it still
 * costs an attempt, so a handler that never settles ends up `failed` instead of
 * pinning the job; the price is that it is not retried until the old call
 * ends or the process restarts).
 */
const unsettled = new Set<number>();

type Outcome = { ok: true; value: unknown } | { ok: false; err: unknown };

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Record what a handler really did, whenever it finally did it. */
async function recordLateOutcome(
  id: number,
  outcome: Outcome,
  policy: JobKindDescriptor<unknown, unknown>['retryPolicy'],
  attempt: number,
): Promise<void> {
  unsettled.delete(id);
  // A failed write (a busy or erroring DB) is retried a few times, so the row
  // is not left `running` until a restart. The claim's attempt number is the
  // guard: a late outcome never overwrites a row that finished or was claimed
  // again by another process meanwhile.
  for (let i = 0; ; i++) {
    try {
      if (outcome.ok) await recordJobResult(id, outcome.value, attempt);
      else await recordJobError(id, errorMessage(outcome.err), policy, attempt);
      return;
    } catch (err) {
      if (i >= 2 || (err instanceof Error && /not found/.test(err.message))) throw err;
      await new Promise((r) => setTimeout(r, 200 * (i + 1)));
    }
  }
}

async function runClaimed<P, R>(
  descriptor: JobKindDescriptor<P, R>,
  claimed: JobRow,
): Promise<RunOnceResult> {
  try {
    if (unsettled.has(claimed.id)) {
      await recordJobError(
        claimed.id,
        'an earlier attempt is still running',
        descriptor.retryPolicy,
        claimed.attempt,
      );
      return 'ran';
    }
    const payload = JSON.parse(claimed.payloadJson) as P;
    const result = await withTimeout(descriptor.handler(payload, claimed.id), descriptor.timeoutMs);
    await recordJobResult(claimed.id, result, claimed.attempt);
  } catch (err) {
    const message = errorMessage(err);
    if (err instanceof JobTimeoutError) {
      unsettled.add(claimed.id);
      if (claimed.attempt >= descriptor.retryPolicy.maxAttempts) {
        await recordJobError(claimed.id, message, descriptor.retryPolicy, claimed.attempt);
        // Out of attempts: the row is `failed` now, but if the handler still
        // finishes, its real outcome replaces that.
        void err.outcome
          .then((o) => recordLateOutcome(claimed.id, o, descriptor.retryPolicy, claimed.attempt))
          .catch(() => {});
      } else {
        // The handler cannot be stopped and is still running: keep the row
        // `running` and record the real outcome once it settles, or give up
        // on it at the ceiling.
        void watchSlowHandler(claimed.id, claimed.attempt, descriptor, err);
      }
    } else {
      await recordJobError(claimed.id, message, descriptor.retryPolicy, claimed.attempt);
    }
  }

  return 'ran';
}

async function watchSlowHandler(
  id: number,
  attempt: number,
  descriptor: Pick<JobKindDescriptor<unknown, unknown>, 'retryPolicy' | 'timeoutMs'>,
  err: JobTimeoutError,
): Promise<void> {
  const policy = descriptor.retryPolicy;
  try {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ceiling = new Promise<'stuck'>((resolve) => {
      timer = setTimeout(() => resolve('stuck'), descriptor.timeoutMs * (STUCK_CEILING_FACTOR - 1));
    });
    const first = await Promise.race([err.outcome, ceiling]);
    clearTimeout(timer);
    if (first === 'stuck') {
      await recordJobError(
        id,
        `job did not finish within ${descriptor.timeoutMs * STUCK_CEILING_FACTOR}ms`,
        policy,
        attempt,
      );
      await recordLateOutcome(id, await err.outcome, policy, attempt);
      return;
    }
    await recordLateOutcome(id, first, policy, attempt);
  } catch {
    // The row was removed meanwhile; nothing left to record.
  }
}

/** Kinds being drained by this process; `again` is set when another drain was asked for meanwhile. */
const draining = new Map<string, { again: boolean }>();

/**
 * Run pending jobs of a kind until none are left. One drain per kind runs in a
 * process at a time: a second call while one is running returns 0 at once and
 * makes the running drain take another pass, so jobs enqueued in the meantime
 * are still picked up and two drains of one kind never overlap.
 */
export async function runUntilIdle<P, R>(descriptor: JobKindDescriptor<P, R>): Promise<number> {
  const active = draining.get(descriptor.kind);
  if (active !== undefined) {
    active.again = true;
    return 0;
  }
  const state = { again: false };
  draining.set(descriptor.kind, state);
  let ran = 0;
  try {
    while (true) {
      const result = await runOnce(descriptor);
      if (result === 'idle') {
        if (!state.again) return ran;
        state.again = false;
        continue;
      }
      ran++;
    }
  } finally {
    draining.delete(descriptor.kind);
  }
}

class JobTimeoutError extends Error {
  constructor(
    ms: number,
    /** What the handler really did, whenever it finishes. */
    readonly outcome: Promise<Outcome>,
  ) {
    super(`job timed out after ${ms}ms`);
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  const outcome = promise.then(
    (value): Outcome => ({ ok: true, value }),
    (err: unknown): Outcome => ({ ok: false, err }),
  );
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new JobTimeoutError(ms, outcome));
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}
