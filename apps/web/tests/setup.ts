// Vitest global setup.
import { afterEach, beforeEach } from 'vitest';
import { cleanup, configure } from '@testing-library/react';
import { resetSignInLimits } from '@/server/auth/sign-in-limiter';
import { resetAnonymousLimits } from '@/server/auth/anonymous-token-limiter';
import { installNetworkGuard, takeBlockedRequests } from './helpers/network-guard';

// findBy*/waitFor default to 1 s, which loaded CI runners (2 CPUs) miss for
// async UI such as the Suwayomi sources picker. A pass still returns as soon
// as the element appears; only a real failure waits the full 10 s.
configure({ asyncUtilTimeout: 10_000 });

// Silence pino warn-level logs from intentional failure-path tests
// (e.g. federatedLookup provider-down scenarios). Tests deliberately
// exercise log.warn paths; surfacing them at default `info` floods
// test output with multi-KB stack traces that drown real signals.
// `error` is high enough to still surface unexpected bugs.
if (!process.env.BOOKKEEPRR_LOG_LEVEL) {
  process.env.BOOKKEEPRR_LOG_LEVEL = 'error';
}

// Route tests simulate the production server wrapper by setting the
// x-bookkeeprr-peer header themselves; this is the flag the wrapper sets.
process.env.BOOKKEEPRR_PEER_STAMPED = '1';

// No test may reach the network (see helpers/network-guard.ts).
installNetworkGuard();

// jsdom lacks ResizeObserver, which Radix primitives (Checkbox/Select size
// hooks) require at render time. Provide a no-op polyfill so component tests
// can mount them.
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  } as unknown as typeof ResizeObserver;
}

// The sign-in limiter is in-process state: start every test with a clean
// slate so failed-login tests never leak a lockout into the next one.
beforeEach(() => {
  resetSignInLimits();
  resetAnonymousLimits();
  takeBlockedRequests();
});

afterEach(() => {
  cleanup();
  const leaked = takeBlockedRequests();
  if (leaked.length > 0) {
    throw new Error(
      `This test tried to reach the network; stub these calls:\n  ${[...new Set(leaked)].join('\n  ')}`,
    );
  }
});
