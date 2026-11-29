import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import {
  SW_SOURCES,
  candidate,
  suwayomiHandlers,
  swResult,
  type SwCall,
} from '../../mocks/suwayomi-discover';
import { mountSettingsScreen } from '../settings/helpers/mount';
import { useConnectivity } from '@/state/connectivityStore';
import { useToasts } from '@/state/toastStore';
import { resetDiscoverAdds, useDiscoverAdds } from '@/state/discoverAddStore';
import { Linking } from 'react-native';
import type { SuwayomiMatchParams } from '@/navigation/types';
import SuwayomiMatch from '@/screens/discover/SuwayomiMatch';
import { SuwayomiDetailBody } from '@/features/discover/suwayomi/SuwayomiDetailBody';
import { toDiscoverResultItem } from '@/api/hooks/useDiscoverSearch';
import { tokenStore } from '@/auth/token-store';

jest.mock('@/auth/token-store', () => ({
  tokenStore: {
    load: jest.fn().mockResolvedValue({
      serverUrl: 'https://srv',
      token: 'phone-token',
      refreshToken: 'r',
      expiresAt: '2999-01-01T00:00:00Z',
      certFingerprint: null,
      userId: 1,
    }),
    save: jest.fn(),
    clear: jest.fn().mockResolvedValue(undefined),
  },
}));

const SRC = SW_SOURCES[0]!.id;
let mockParams: SuwayomiMatchParams;
const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => ({
    goBack: mockGoBack,
    navigate: jest.fn(),
    getParent: () => undefined,
    getState: () => ({ routeNames: [] }),
  }),
  useRoute: () => ({ params: mockParams }),
}));

const PARAMS: SuwayomiMatchParams = {
  contentType: 'manga',
  sourceId: SRC,
  sourceName: 'MangaDex',
  lang: 'en',
  mangaId: 101,
  title: 'Frieren',
  url: '/title/101',
  thumbnailUrl: '/api/v1/manga/101/thumbnail',
  chapterCount: 120,
  author: 'Kanehito Yamada',
  description: 'An elf mage outlives her party.',
  status: 'ONGOING',
  genres: ['Fantasy'],
};

const calls: SwCall[] = [];
function serve(opts: Parameters<typeof suwayomiHandlers>[1] = {}, comicvine = true) {
  calls.length = 0;
  server.use(
    ...suwayomiHandlers(calls, opts),
    http.get('https://srv/api/discover/sources', () =>
      HttpResponse.json({
        sources: [
          { id: 'anilist', label: 'AniList', configured: true, enabled: true },
          { id: 'comicvine', label: 'ComicVine', configured: comicvine, enabled: true },
        ],
        suwayomi: { sources: SW_SOURCES },
      }),
    ),
  );
}

const posted = () => calls.find((c) => c.method === 'POST' && c.path === '/api/series');
const puts = () => calls.filter((c) => c.method === 'PUT');
const toastText = () => useToasts.getState().toasts.map((t) => t.message);

beforeEach(() => {
  mockParams = PARAMS;
  mockGoBack.mockClear();
  useToasts.setState({ toasts: [] });
  useConnectivity.setState({ deviceOnline: true, serverReachable: true });
});

it('preselects the best candidate, then adds it with the Suwayomi link', async () => {
  serve();
  await mountSettingsScreen(<SuwayomiMatch />);
  await waitFor(() => expect(screen.getByTestId('suwayomi-match-candidate-0')).toBeTruthy());
  expect(screen.getByTestId('suwayomi-match-candidate-0').props.accessibilityState.checked).toBe(
    true,
  );
  // Manga can always fall back to the source's own details.
  expect(screen.getByTestId('suwayomi-match-none')).toBeTruthy();
  expect(screen.getByText('MangaDex · EN · 120 chapters')).toBeTruthy();

  await fireEvent.press(screen.getByTestId('suwayomi-match-continue'));
  await waitFor(() => expect(screen.getByTestId('suwayomi-add-confirm')).toBeTruthy());
  // Suwayomi delivers chapters: track by starts on chapters.
  expect(screen.getByTestId('discover-track-chapter').props.accessibilityState.checked).toBe(true);
  await fireEvent.press(screen.getByTestId('suwayomi-add-confirm'));
  await waitFor(() => expect(posted()).toBeTruthy());
  expect(posted()!.body).toMatchObject({
    contentType: 'manga',
    anilistId: 154587,
    granularity: 'chapter',
    suwayomiLink: {
      sourceId: SRC,
      sourceName: 'MangaDex',
      mangaId: 101,
      mangaTitle: 'Frieren',
      mangaUrl: '/title/101',
      thumbnailUrl: '/api/v1/manga/101/thumbnail',
      chapterCount: 120,
    },
  });
  await waitFor(() =>
    expect(toastText()).toContain('Added and linked "Frieren: Beyond Journey’s End"'),
  );
  expect(mockGoBack).toHaveBeenCalled();
});

it('the source-details fallback sends no provider ids', async () => {
  serve({ candidates: [] });
  await mountSettingsScreen(<SuwayomiMatch />);
  await waitFor(() => expect(screen.getByTestId('suwayomi-match-empty')).toBeTruthy());
  expect(screen.getByTestId('suwayomi-match-none').props.accessibilityState.checked).toBe(true);
  await fireEvent.press(screen.getByTestId('suwayomi-match-continue'));
  await fireEvent.press(screen.getByTestId('suwayomi-add-confirm'));
  await waitFor(() => expect(posted()).toBeTruthy());
  const body = posted()!.body as Record<string, unknown>;
  expect(body.anilistId).toBeUndefined();
  expect(body).toMatchObject({
    titleEnglish: 'Frieren',
    status: 'releasing',
    description: 'An elf mage outlives her party.',
    suwayomiLink: { mangaId: 101 },
  });
});

it('a library candidate links that series instead (PUT), asking volumes or chapters on 409', async () => {
  serve({
    candidates: [
      {
        result: candidate('154587', 'Frieren'),
        library: { seriesId: 7, title: 'Frieren (library)', kind: 'id' },
      },
    ],
    linkedSeries: { seriesId: 7, title: 'Frieren (library)' },
    linkStatus: (n) =>
      n === 1
        ? { status: 409, body: { error: 'needs-granularity-choice', ownedVolumeFiles: 0 } }
        : { status: 200, body: { pollJobId: null } },
  });
  await mountSettingsScreen(<SuwayomiMatch />);
  await waitFor(() => expect(screen.getByTestId('suwayomi-match-link')).toBeTruthy());
  expect(screen.getByTestId('suwayomi-match-linked')).toBeTruthy();
  expect(screen.queryByTestId('suwayomi-match-continue')).toBeNull();
  await fireEvent.press(screen.getByTestId('suwayomi-match-link'));
  await waitFor(() => expect(screen.getByTestId('granularity-switch')).toBeTruthy());
  expect(posted()).toBeUndefined();
  await fireEvent.press(screen.getByTestId('granularity-switch'));
  await waitFor(() => expect(puts()).toHaveLength(2));
  expect(puts()[0]!.path).toBe('/api/series/7/suwayomi/link');
  expect(puts()[1]!.body).toMatchObject({ mangaId: 101, switchToChapters: true });
  await waitFor(() => expect(toastText()).toContain('Linked "Frieren (library)"'));
});

it('linking an existing series marks the source tile added', async () => {
  resetDiscoverAdds();
  serve({
    candidates: [
      {
        result: candidate('154587', 'Frieren'),
        library: { seriesId: 7, title: 'Frieren (library)', kind: 'id' },
      },
    ],
    linkedSeries: null,
    linkStatus: () => ({ status: 200, body: { pollJobId: null } }),
  });
  await mountSettingsScreen(<SuwayomiMatch />);
  await waitFor(() => expect(screen.getByTestId('suwayomi-match-link')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('suwayomi-match-link'));
  const key = `manga:suwayomi:${SRC}:101`;
  await waitFor(() => expect(useDiscoverAdds.getState().states[key]).toBe('added'));
  expect(useDiscoverAdds.getState().seriesIds[key]).toBe('7');
});

it('the detail opens only web links from the source', async () => {
  serve();
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  const hostile = toDiscoverResultItem(swResult(101, 'Frieren'), 'https://srv');
  hostile.suwayomi = { ...hostile.suwayomi!, realUrl: 'intent://evil#Intent;end' };
  await mountSettingsScreen(
    <SuwayomiDetailBody
      result={hostile}
      type="manga"
      onClose={jest.fn()}
      onOpenSeries={jest.fn()}
    />,
  );
  await waitFor(() => expect(screen.getByText(/Frieren/)).toBeTruthy());
  expect(screen.queryByLabelText('Open on MangaDex')).toBeNull();
  open.mockRestore();
});

it('a create echoing the volume/chapter question opens the sheet, then PUTs the choice', async () => {
  serve({ createEcho: { ok: false, error: 'needs-granularity-choice', ownedVolumeFiles: 0 } });
  await mountSettingsScreen(<SuwayomiMatch />);
  await waitFor(() => expect(screen.getByTestId('suwayomi-match-continue')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('suwayomi-match-continue'));
  await fireEvent.press(screen.getByTestId('suwayomi-add-confirm'));
  await waitFor(() => expect(screen.getByTestId('granularity-switch')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('granularity-switch'));
  await waitFor(() => expect(puts()).toHaveLength(1));
  expect(puts()[0]!.path).toBe('/api/series/42/suwayomi/link');
  expect(puts()[0]!.body).toMatchObject({ switchToChapters: true, mangaId: 101 });
  await waitFor(() =>
    expect(toastText()).toContain('Added and linked "Frieren: Beyond Journey’s End"'),
  );
});

it('answering the question keeps Add options away while the link is sent', async () => {
  serve({ createEcho: { ok: false, error: 'needs-granularity-choice', ownedVolumeFiles: 0 } });
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  server.use(
    http.put('https://srv/api/series/:id/suwayomi/link', async () => {
      await gate;
      return HttpResponse.json({ pollJobId: null });
    }),
  );
  await mountSettingsScreen(<SuwayomiMatch />);
  await waitFor(() => expect(screen.getByTestId('suwayomi-match-continue')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('suwayomi-match-continue'));
  await fireEvent.press(screen.getByTestId('suwayomi-add-confirm'));
  await waitFor(() => expect(screen.getByTestId('granularity-switch')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('granularity-switch'));
  // Past the handoff and the slide: Add options has not come back.
  await act(async () => {
    await new Promise((r) => setTimeout(r, 900));
  });
  expect(screen.queryByTestId('suwayomi-add-confirm')).toBeNull();
  release();
  await waitFor(() =>
    expect(toastText()).toContain('Added and linked "Frieren: Beyond Journey’s End"'),
  );
  expect(screen.queryByTestId('suwayomi-add-confirm')).toBeNull();
});

it('another refusal still adds the series and warns', async () => {
  serve({ createEcho: { ok: false, error: 'manga already linked' } });
  await mountSettingsScreen(<SuwayomiMatch />);
  await waitFor(() => expect(screen.getByTestId('suwayomi-match-continue')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('suwayomi-match-continue'));
  await fireEvent.press(screen.getByTestId('suwayomi-add-confirm'));
  await waitFor(() =>
    expect(toastText()).toContain(
      'Added "Frieren: Beyond Journey’s End". Linking failed: manga already linked',
    ),
  );
  expect(mockGoBack).toHaveBeenCalled();
});

it('comics without ComicVine say so and offer no fallback', async () => {
  mockParams = { ...PARAMS, contentType: 'comic' };
  serve({}, false);
  await mountSettingsScreen(<SuwayomiMatch />);
  await waitFor(() => expect(screen.getByTestId('suwayomi-match-comicvine')).toBeTruthy());
  expect(screen.getByText('Comic matching needs ComicVine')).toBeTruthy();
  expect(screen.queryByTestId('suwayomi-match-none')).toBeNull();
  expect(calls.some((c) => c.path === '/api/suwayomi/match')).toBe(false);
});

it('offline, Continue and Link are gated', async () => {
  serve();
  await mountSettingsScreen(<SuwayomiMatch />);
  await waitFor(() => expect(screen.getByTestId('suwayomi-match-continue')).toBeTruthy());
  await act(async () => {
    useConnectivity.setState({ deviceOnline: false, serverReachable: false });
  });
  await fireEvent.press(screen.getByTestId('suwayomi-match-continue'));
  expect(toastText()).toContain('Unavailable offline');
  expect(screen.queryByTestId('suwayomi-add-confirm')).toBeNull();
});

it('a 409 on add (the series exists already) offers to link it, and Link it PUTs the link', async () => {
  serve();
  server.use(
    http.post('https://srv/api/series', () =>
      HttpResponse.json({ error: 'already exists', id: 7 }, { status: 409 }),
    ),
  );
  await mountSettingsScreen(<SuwayomiMatch />);
  await waitFor(() => expect(screen.getByTestId('suwayomi-match-continue')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('suwayomi-match-continue'));
  await fireEvent.press(screen.getByTestId('suwayomi-add-confirm'));
  await waitFor(() =>
    expect(toastText()).toContain('"Frieren: Beyond Journey’s End" is already in your library'),
  );
  const conflict = useToasts.getState().toasts.find((t) => t.message.includes('already'))!;
  expect(conflict.action?.label).toBe('Link it');
  expect(puts()).toHaveLength(0);
  await act(async () => {
    conflict.action!.onPress();
  });
  await waitFor(() => expect(puts()).toHaveLength(1));
  expect(puts()[0]!.path).toBe('/api/series/7/suwayomi/link');
  expect(puts()[0]!.body).toMatchObject({ sourceId: SRC, mangaId: 101 });
  await waitFor(() => expect(toastText()).toContain('Linked "Frieren: Beyond Journey’s End"'));
});

it('Link it after leaving the screen says where to finish when the link asks volumes or chapters', async () => {
  serve({
    linkStatus: () => ({
      status: 409,
      body: { error: 'needs-granularity-choice', ownedVolumeFiles: 0 },
    }),
  });
  server.use(
    http.post('https://srv/api/series', () =>
      HttpResponse.json({ error: 'already exists', id: 7 }, { status: 409 }),
    ),
  );
  await mountSettingsScreen(<SuwayomiMatch />);
  await waitFor(() => expect(screen.getByTestId('suwayomi-match-continue')).toBeTruthy());
  await fireEvent.press(screen.getByTestId('suwayomi-match-continue'));
  await fireEvent.press(screen.getByTestId('suwayomi-add-confirm'));
  await waitFor(() =>
    expect(toastText()).toContain('"Frieren: Beyond Journey’s End" is already in your library'),
  );
  const conflict = useToasts.getState().toasts.find((t) => t.message.includes('already'))!;
  // The user goes back; the toast is still up and they press Link it.
  await screen.unmount();
  await act(async () => {
    conflict.action!.onPress();
  });
  await waitFor(() => expect(puts()).toHaveLength(1));
  await waitFor(() =>
    expect(toastText()).toContain('"Frieren: Beyond Journey’s End" isn\'t linked yet'),
  );
  const last = useToasts.getState().toasts.at(-1)!;
  expect(last.sub).toBe('Pick volumes or chapters from the series page.');
});

it('a 403 on the match step says admins only and does not sign out', async () => {
  (tokenStore.clear as jest.Mock).mockClear();
  serve();
  server.use(
    http.get('https://srv/api/suwayomi/match', () =>
      HttpResponse.json({ error: 'admin only' }, { status: 403 }),
    ),
  );
  await mountSettingsScreen(<SuwayomiMatch />);
  await waitFor(() =>
    expect(screen.getByTestId('suwayomi-match-error')).toHaveTextContent(
      'Only admins can use Suwayomi.',
    ),
  );
  expect(tokenStore.clear).not.toHaveBeenCalled();
});

it('a 403 on the manga detail says admins only and does not sign out', async () => {
  (tokenStore.clear as jest.Mock).mockClear();
  serve();
  server.use(
    http.get('https://srv/api/suwayomi/manga/:id', () =>
      HttpResponse.json({ error: 'admin only' }, { status: 403 }),
    ),
  );
  await mountSettingsScreen(
    <SuwayomiDetailBody
      result={toDiscoverResultItem(swResult(101, 'Frieren'), 'https://srv')}
      type="manga"
      onClose={jest.fn()}
      onOpenSeries={jest.fn()}
    />,
  );
  await waitFor(() =>
    expect(screen.getByTestId('discover-suwayomi-detail-error')).toHaveTextContent(
      'Only admins can use Suwayomi.',
    ),
  );
  expect(tokenStore.clear).not.toHaveBeenCalled();
});
