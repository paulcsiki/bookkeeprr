/**
 * Replay screens poll while a run is running (web's ReplayCard polls every 5 s),
 * and only while the screen is focused and the app is active.
 */
import { REPLAY_POLL_MS, replayRunPollMs, replaysPollMs } from '@/api/hooks/useMatcherReplays';
import { fixtureReplayRuns } from '../../mocks/fixtures';

const running = { ...fixtureReplayRuns[0]!, status: 'running' as const, completedAt: null };

it('polls the runs list while a run is running', () => {
  expect(replaysPollMs({ runs: [running, ...fixtureReplayRuns] }, true)).toBe(REPLAY_POLL_MS);
  expect(replaysPollMs({ runs: fixtureReplayRuns }, true)).toBe(false);
  expect(replaysPollMs({ runs: [running] }, false)).toBe(false);
  expect(replaysPollMs(undefined, true)).toBe(false);
});

it('polls a run detail while that run is running', () => {
  expect(replayRunPollMs({ run: running, rows: [], total: 0 }, true)).toBe(REPLAY_POLL_MS);
  expect(replayRunPollMs({ run: fixtureReplayRuns[0]!, rows: [], total: 0 }, true)).toBe(false);
  expect(replayRunPollMs({ run: running, rows: [], total: 0 }, false)).toBe(false);
});
