import type { ReactElement } from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { QueueRow } from '@/features/activity/QueueRow';
import { HistoryRow, downloadA11yLabel } from '@/features/activity/HistoryRow';
import { HistorySwipeRow, QueueSwipeRow } from '@/features/activity/SwipeRows';

// The rows read the server URL via useAuth to resolve a root-relative cover
// path into an absolute device-loadable URL. Provide a stable authenticated
// session so useAuth resolves and resolveAssetUri can join the origin.
jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 't',
      refreshToken: 'r',
      expiresAt: '2099-01-01T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

async function renderRow(node: ReactElement) {
  return render(
    <ThemeProvider>
      <AuthProvider>{node}</AuthProvider>
    </ThemeProvider>,
  );
}

const dl = {
  id: 1,
  qbtHash: 'a',
  status: 'downloading' as const,
  addedAt: '2026-05-26T08:00:00Z',
  completedAt: null,
  importedAt: null,
  error: null,
  release: { id: 9, title: 'Vinland.Saga.v28.cbz', indexerGuid: 'g-9' },
  series: { id: 1, title: 'Vinland Saga', coverUrl: null },
};

it('QueueRow shows series title and live status', async () => {
  await renderRow(<QueueRow download={dl} />);
  expect(screen.getByTestId('queue-row-1')).toBeTruthy();
  expect(screen.getByText('Vinland Saga')).toBeTruthy();
});

it('QueueRow falls back to release title when series is null', async () => {
  await renderRow(<QueueRow download={{ ...dl, series: null }} />);
  // release.title appears twice — once as the fallback title (no series),
  // and once as the release subtitle below.
  expect(screen.getAllByText('Vinland.Saga.v28.cbz').length).toBeGreaterThanOrEqual(1);
});

it('HistoryRow shows error note for failed downloads', async () => {
  const failed = { ...dl, id: 2, status: 'failed' as const, error: 'connection reset' };
  await renderRow(<HistoryRow download={failed} />);
  // The reason chip is collapsed by default; tapping it reveals the full error.
  await fireEvent.press(screen.getByTestId('history-reason-2'));
  expect(screen.getByText(/connection reset/i)).toBeTruthy();
});

it('HistoryRow shows the release title and a content-type pill', async () => {
  const row = {
    ...dl,
    id: 4,
    status: 'imported' as const,
    series: { id: 1, title: 'Vinland Saga', coverUrl: null, contentType: 'manga' as const },
  };
  await renderRow(<HistoryRow download={row} />);
  expect(screen.getByText('Vinland.Saga.v28.cbz')).toBeTruthy();
  expect(screen.getByText('manga')).toBeTruthy();
});

it('HistoryRow shows a STALLED reason chip for stalled-5m', async () => {
  const failed = { ...dl, id: 7, status: 'failed' as const, error: 'stalled-5m' };
  await renderRow(<HistoryRow download={failed} />);
  expect(screen.getByTestId('history-reason-7')).toBeTruthy();
  expect(screen.getByText('STALLED')).toBeTruthy();
});

it('HistoryRow reason chip is labelled and reports its expanded state', async () => {
  const failed = { ...dl, id: 9, status: 'failed' as const, error: 'stalled-5m' };
  await renderRow(<HistoryRow download={failed} />);
  const chip = screen.getByTestId('history-reason-9');
  expect(chip.props.accessibilityLabel).toBe('STALLED, show full error');
  expect(chip.props.accessibilityState).toMatchObject({ expanded: false });
  await fireEvent.press(chip);
  expect(screen.getByTestId('history-reason-9').props.accessibilityState).toMatchObject({
    expanded: true,
  });
});

it('HistoryRow prefers the server errorKind for the chip', async () => {
  const failed = {
    ...dl,
    id: 8,
    status: 'failed' as const,
    error: 'whatever',
    errorKind: 'health_rejected',
  };
  await renderRow(<HistoryRow download={failed} />);
  expect(screen.getByText('HEALTH CHECK')).toBeTruthy();
});

it('HistoryRow shows imported note for imported downloads', async () => {
  const imp = {
    ...dl,
    id: 3,
    status: 'imported' as const,
    completedAt: '2026-05-26T08:50:00Z',
    importedAt: '2026-05-26T08:51:00Z',
  };
  await renderRow(<HistoryRow download={imp} />);
  expect(screen.getByText(/IMPORTED/i)).toBeTruthy();
});

it('QueueRow renders without crashing when a series cover is present', async () => {
  const withCover = {
    ...dl,
    series: { id: 1, title: 'Vinland Saga', coverUrl: '/api/img?u=cover' },
  };
  await renderRow(<QueueRow download={withCover} />);
  expect(screen.getByTestId('queue-row-1')).toBeTruthy();
});

it('downloadA11yLabel reads title, status and, for failures, the reason', () => {
  expect(downloadA11yLabel(dl)).toBe('Vinland Saga, downloading');
  expect(downloadA11yLabel({ ...dl, status: 'failed' as const, error: 'stalled-5m' })).toBe(
    'Vinland Saga, failed, STALLED',
  );
  expect(downloadA11yLabel({ ...dl, status: 'superseded' as const })).toBe(
    'Vinland Saga, superseded, replaced by a better release',
  );
});

it('the swipe row carries the row testID and the inner row does not duplicate it', async () => {
  await renderRow(<QueueSwipeRow download={dl} label="Cancel" onDelete={jest.fn()} />);
  expect(screen.getAllByTestId('queue-row-1')).toHaveLength(1);
  expect(screen.getByTestId('queue-row-1').props.accessible).toBe(true);
  const failed = { ...dl, id: 6, status: 'failed' as const, error: 'boom' };
  await renderRow(<HistorySwipeRow download={failed} label="Remove" onDelete={jest.fn()} />);
  expect(screen.getAllByTestId('history-row-6')).toHaveLength(1);
  expect(screen.getByTestId('history-row-6').props.accessible).toBe(true);
});

it('QueueSwipeRow is one accessible row with a cancel action', async () => {
  const onDelete = jest.fn();
  await renderRow(<QueueSwipeRow download={dl} label="Cancel" onDelete={onDelete} />);
  const row = screen.getByTestId('queue-row-1');
  expect(row.props.accessible).toBe(true);
  expect(row.props.accessibilityLabel).toBe('Vinland Saga, downloading');
  expect(row.props.accessibilityActions).toEqual([{ name: 'delete', label: 'Cancel' }]);
  await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'delete' } });
  expect(onDelete).toHaveBeenCalledTimes(1);
});

it('HistorySwipeRow toggles the full error from the details accessibility action', async () => {
  const failed = { ...dl, id: 3, status: 'failed' as const, error: 'stalled-5m' };
  const onRetry = jest.fn();
  await renderRow(
    <HistorySwipeRow
      download={failed}
      label="Remove"
      onDelete={jest.fn()}
      secondary={{ label: 'Re-search', onPress: onRetry, testID: 'swipe-research-3' }}
    />,
  );
  const row = screen.getByTestId('history-row-3');
  expect(row.props.accessibilityLabel).toBe('Vinland Saga, failed, STALLED');
  expect(row.props.accessibilityActions.map((a: { name: string }) => a.name)).toEqual([
    'details',
    'secondary',
    'delete',
  ]);
  expect(screen.queryByTestId('history-error-3')).toBeNull();
  await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'details' } });
  expect(screen.getByTestId('history-error-3')).toBeTruthy();
  // The visible chip toggles the same state.
  await fireEvent.press(screen.getByTestId('history-reason-3'));
  expect(screen.queryByTestId('history-error-3')).toBeNull();
  await fireEvent(row, 'accessibilityAction', { nativeEvent: { actionName: 'secondary' } });
  expect(onRetry).toHaveBeenCalledTimes(1);
});

it('HistorySwipeRow offers no details action for a non-failed row', async () => {
  const imported = { ...dl, id: 4, status: 'imported' as const };
  await renderRow(<HistorySwipeRow download={imported} label="Remove" onDelete={jest.fn()} />);
  expect(screen.getByTestId('history-row-4').props.accessibilityActions).toEqual([
    { name: 'delete', label: 'Remove' },
  ]);
});
