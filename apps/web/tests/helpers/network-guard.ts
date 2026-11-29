/**
 * Tests never reach the network. The global fetch is wrapped so a request to
 * anything but a loopback host fails the way an offline machine does
 * (TypeError "fetch failed"), deterministically and at once, instead of
 * depending on whether openlibrary.org or Google Books answer in time.
 *
 * Tests stub fetch (vi.spyOn / vi.stubGlobal) or inject a fetcher as before;
 * those stubs sit on top of this guard. A request that gets through to the
 * guard is a leak and fails the test (see takeBlockedRequests in setup.ts);
 * with BOOKKEEPRR_TEST_NETWORK_LOG=<file> each one is also appended to that
 * file with the test name.
 */

import { appendFileSync } from 'node:fs';
import { expect } from 'vitest';

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

const blockedRequests: string[] = [];

/** The requests blocked since the last call (and forget them). */
export function takeBlockedRequests(): string[] {
  return blockedRequests.splice(0, blockedRequests.length);
}

function urlOf(input: unknown): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  if (input !== null && typeof input === 'object' && 'url' in input) {
    return String((input as { url: unknown }).url);
  }
  return String(input);
}

function isLoopback(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol === 'data:' || u.protocol === 'blob:') return true;
    return LOOPBACK.has(u.hostname) || u.hostname.endsWith('.localhost');
  } catch {
    return true; // relative URLs (jsdom) never leave the process
  }
}

export function installNetworkGuard(): void {
  const real = globalThis.fetch;
  if (typeof real !== 'function' || (real as { __networkGuard?: true }).__networkGuard) return;
  const guarded = async function fetch(input: unknown, init?: unknown): Promise<Response> {
    const url = urlOf(input);
    if (isLoopback(url)) {
      return real(input as Parameters<typeof real>[0], init as Parameters<typeof real>[1]);
    }
    blockedRequests.push(url);
    const log = process.env.BOOKKEEPRR_TEST_NETWORK_LOG;
    if (log) {
      let name = '?';
      try {
        name = `${expect.getState().testPath ?? '?'} > ${expect.getState().currentTestName ?? '?'}`;
      } catch {
        // outside a test
      }
      appendFileSync(log, `${name}\t${url}\n`);
    }
    throw new TypeError('fetch failed', {
      cause: new Error(`network access is disabled in tests (${url})`),
    });
  };
  (guarded as { __networkGuard?: true }).__networkGuard = true;
  globalThis.fetch = guarded as typeof globalThis.fetch;
}
