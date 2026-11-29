import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import type { ReactElement } from 'react';
import { CreateGroupSheet } from '@/features/library/groups/CreateGroupSheet';
import { RenameGroupSheet } from '@/features/library/groups/RenameGroupSheet';
import { DeleteGroupConfirmSheet } from '@/features/library/groups/DeleteGroupConfirmSheet';
import { MoveToGroupSheet } from '@/features/library/groups/MoveToGroupSheet';
import { KitPlatformProvider } from '@/components/kit';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { server } from '../../mocks/server';

// Tablet-sized window: the shared group sheets render tablet surfaces
// (centred dialogs, the form / side sheet) instead of the phone bottom sheet.
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 1180, height: 820 }),
}));
jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 't',
      refreshToken: 'r',
      expiresAt: '2026-08-25T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));

const BASE = 'https://srv';
const SHONEN = {
  id: 1,
  name: 'Shonen',
  parentId: null,
  path: 'Shonen',
  seriesCount: 2,
  subgroupCount: 1,
};
const CLASSICS = {
  id: 2,
  name: 'Classics',
  parentId: 1,
  path: 'Shonen / Classics',
  seriesCount: 1,
  subgroupCount: 0,
};
const EMPTY = {
  id: 3,
  name: 'Seinen',
  parentId: null,
  path: 'Seinen',
  seriesCount: 0,
  subgroupCount: 0,
};
const GROUPS = [SHONEN, CLASSICS, EMPTY];

async function wrap(ui: ReactElement, platform: 'ios' | 'android' = 'ios') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  await render(
    <ThemeProvider>
      <KitPlatformProvider platform={platform}>
        <AuthProvider>
          <QueryClientProvider client={qc}>{ui}</QueryClientProvider>
        </AuthProvider>
      </KitPlatformProvider>
    </ThemeProvider>,
  );
  await act(async () => {
    await Promise.resolve();
  });
}

beforeEach(() => {
  server.use(http.get(`${BASE}/api/library/groups`, () => HttpResponse.json({ groups: GROUPS })));
});

describe.each(['ios', 'android'] as const)('tablet group surfaces (%s)', (platform) => {
  it('New group is a dialog with the context line, the field and the confirm', async () => {
    let received: unknown = null;
    server.use(
      http.post(`${BASE}/api/library/groups`, async ({ request }) => {
        received = await request.json();
        return HttpResponse.json({ ...EMPTY, id: 9, name: 'Isekai', parentId: 2 }, { status: 201 });
      }),
    );
    const onClose = jest.fn();
    await wrap(
      <CreateGroupSheet visible parentId={2} groups={GROUPS} onClose={onClose} />,
      platform,
    );
    expect(screen.getByTestId('create-group')).toBeTruthy();
    expect(screen.queryByTestId('create-group-sheet')).toBeNull();
    expect(screen.getByText('In Shonen / Classics')).toBeTruthy();
    expect(screen.getByTestId('create-group-confirm')).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('create-group-input'), '  Isekai ');
    await fireEvent.press(screen.getByTestId('create-group-confirm'));
    await waitFor(() => expect(received).toEqual({ name: 'Isekai', parentId: 2 }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  }, 30_000);

  it('a duplicate sibling name shows the inline error and keeps the confirm off', async () => {
    await wrap(
      <CreateGroupSheet visible parentId={null} groups={GROUPS} onClose={() => {}} />,
      platform,
    );
    await fireEvent.changeText(screen.getByTestId('create-group-input'), 'shonen');
    expect(screen.getByTestId('create-group-error')).toBeTruthy();
    expect(screen.getByTestId('create-group-confirm')).toBeDisabled();
  }, 30_000);

  it('Rename opens the same dialog prefilled', async () => {
    await wrap(<RenameGroupSheet group={SHONEN} visible onClose={() => {}} />, platform);
    expect(screen.getByTestId('rename-group')).toBeTruthy();
    expect(screen.getByTestId('rename-group-input').props.value).toBe('Shonen');
  }, 30_000);

  it('Delete group gates a non-empty group behind its name and is a danger dialog', async () => {
    const deleted = jest.fn();
    server.use(
      http.delete(`${BASE}/api/library/groups/1`, () => {
        deleted();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await wrap(
      <DeleteGroupConfirmSheet
        group={SHONEN}
        groups={GROUPS}
        visible
        onClose={() => {}}
        onDeleted={() => {}}
      />,
      platform,
    );
    expect(screen.getByTestId('delete-group')).toBeTruthy();
    expect(screen.getByText('Delete "Shonen"?')).toBeTruthy();
    expect(screen.getByTestId('delete-group-confirm')).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('delete-group-input'), 'Shonen');
    expect(screen.getByTestId('delete-group-confirm')).not.toBeDisabled();
    await fireEvent.press(screen.getByTestId('delete-group-confirm'));
    await waitFor(() => expect(deleted).toHaveBeenCalled());
  }, 30_000);

  it('an empty group deletes without typing the name', async () => {
    await wrap(
      <DeleteGroupConfirmSheet
        group={EMPTY}
        groups={GROUPS}
        visible
        onClose={() => {}}
        onDeleted={() => {}}
      />,
      platform,
    );
    expect(screen.queryByTestId('delete-group-input')).toBeNull();
    expect(screen.getByTestId('delete-group-confirm')).not.toBeDisabled();
  }, 30_000);

  it('Move to group is a tablet sheet with the same radio tree and confirm', async () => {
    await wrap(
      <MoveToGroupSheet
        series={{ id: 7, title: 'Berserk', coverUrl: null, groupId: null }}
        visible
        onClose={() => {}}
      />,
      platform,
    );
    expect(screen.getByTestId('move-sheet')).toBeTruthy();
    expect(screen.getByTestId('move-sheet-panel')).toBeTruthy();
    expect(screen.getByTestId('move-row-root')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('move-row-1')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('move-row-1'));
    expect(screen.getByTestId('move-confirm')).not.toBeDisabled();
  }, 30_000);
});
