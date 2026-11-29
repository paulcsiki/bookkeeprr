import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { KitPlatformProvider } from '@/components/kit';
import { resetDiscoverAdds } from '@/state/discoverAddStore';
import { server } from '../../mocks/server';

// The tablet detail sheet: a wide sheet, two columns where the panel is wide
// enough (iPad form sheet), stacked in the Android side sheet.
const mockWin = { width: 1194, height: 834 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWin,
}));
jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 't',
      refreshToken: 'r',
      expiresAt: '2999-01-01T00:00:00Z',
      certFingerprint: null,
    }),
    save: jest.fn(),
    clear: jest.fn(),
  },
}));
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      navigate: jest.fn(),
      goBack: jest.fn(),
      getParent: () => ({ navigate: jest.fn(), dispatch: jest.fn() }),
    }),
  };
});
jest.mock('@/api/hooks/useQualityProfiles', () => ({
  useQualityProfiles: () => ({
    data: [{ id: 1, name: 'Default', isDefault: true }],
    isLoading: false,
  }),
  defaultProfileId: (p: { id: number }[] | undefined) => p?.[0]?.id,
}));

import { DiscoverDetailSheet } from '@/screens/discover/DiscoverDetailSheet';
import type { DiscoverResultItem } from '@/api/hooks/useDiscoverSearch';

const BASE = 'https://srv';
const result: DiscoverResultItem = {
  contentType: 'manga',
  sourceId: '42',
  title: 'Berserk',
  author: 'Kentaro Miura',
  year: 1989,
  isbn: null,
  coverUrl: null,
  source: 'anilist',
  detail: null,
  inLib: false,
  inLibSeriesId: null,
  sources: null,
  malId: null,
};

function renderWith(node: ReactNode, platform: 'ios' | 'android' = 'ios') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <KitPlatformProvider platform={platform}>
        <AuthProvider>
          <QueryClientProvider client={qc}>{node}</QueryClientProvider>
        </AuthProvider>
      </KitPlatformProvider>
    </ThemeProvider>,
  );
}

let posted: Record<string, unknown> | null = null;
beforeEach(() => {
  mockWin.width = 1194;
  mockWin.height = 834;
  resetDiscoverAdds();
  posted = null;
  server.use(
    http.get(`${BASE}/api/discover/detail`, () =>
      HttpResponse.json({ description: 'A synopsis.', totalVolumes: 41, genres: ['Dark'] }),
    ),
    http.get(`${BASE}/api/library/groups`, () => HttpResponse.json({ groups: [] })),
    http.post(`${BASE}/api/series`, async ({ request }) => {
      posted = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ id: 99 }, { status: 201 });
    }),
  );
});

describe('DiscoverDetailSheet on a tablet', () => {
  it('iPad: a wide form sheet with the add options open beside the synopsis', async () => {
    await renderWith(<DiscoverDetailSheet result={result} onClose={jest.fn()} />);
    expect(screen.getByTestId('discover-detail-sheet')).toBeTruthy();
    expect(screen.getByTestId('discover-detail-sheet-panel').props.style).toBeTruthy();
    // No phone bottom-sheet handle and no collapsible header.
    expect(screen.queryByTestId('discover-add-options')).toBeNull();
    expect(screen.getByTestId('discover-detail-aside')).toBeTruthy();
    expect(screen.getByText('Add options')).toBeTruthy();
    // The fields are there without expanding anything.
    expect(screen.getByTestId('discover-add-folder')).toBeTruthy();
    expect(screen.getByTestId('discover-monitor-future')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('A synopsis.')).toBeTruthy());
  });

  it('adds with the options chosen in the trailing column', async () => {
    const onClose = jest.fn();
    await renderWith(<DiscoverDetailSheet result={result} onClose={onClose} />);
    await fireEvent.press(screen.getByTestId('discover-monitor-missing'));
    await waitFor(() => expect(screen.getByTestId('discover-detail-add')).not.toBeDisabled());
    await fireEvent.press(screen.getByTestId('discover-detail-add'));
    await waitFor(() => expect(posted).not.toBeNull());
    expect(JSON.stringify(posted)).toContain('missing');
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('is two columns on the iPad form sheet and stacked in the Android side sheet', async () => {
    const ios = await renderWith(<DiscoverDetailSheet result={result} onClose={jest.fn()} />);
    expect(JSON.stringify(screen.getByTestId('discover-detail-aside').props.style)).toContain(
      '"width":280',
    );
    await ios.unmount();
    await renderWith(<DiscoverDetailSheet result={result} onClose={jest.fn()} />, 'android');
    const aside = JSON.stringify(screen.getByTestId('discover-detail-aside').props.style);
    expect(aside).not.toContain('"width":280');
    expect(aside).toContain('borderTopWidth');
  });

  it('a narrow tablet window stacks the columns even on the iPad', async () => {
    mockWin.width = 640;
    mockWin.height = 1000;
    await renderWith(<DiscoverDetailSheet result={result} onClose={jest.fn()} />);
    expect(JSON.stringify(screen.getByTestId('discover-detail-aside').props.style)).toContain(
      'borderTopWidth',
    );
  });
});
