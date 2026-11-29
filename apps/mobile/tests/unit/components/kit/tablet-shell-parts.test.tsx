import { fireEvent } from '@testing-library/react-native';
import { AccountMenu } from '@/components/kit/tablet/AccountMenu';
import { SidebarFooter } from '@/components/kit/tablet/SidebarFooter';
import { summarizeDownloads, type ShellDownloadStatus } from '@/features/shell/downloadStatus';
import { DownloadsResponse } from '@/api/schemas';
import { renderKit, styleOf, T } from './helpers';
import { isTabletDevice } from '@/responsive/deviceKind';

const mockWin = { width: 1180, height: 820 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWin,
}));

const status = (over: Partial<ShellDownloadStatus> = {}): ShellDownloadStatus => ({
  state: 'idle',
  count: 0,
  speed: 0,
  title: null,
  progress: null,
  clientName: 'qBittorrent',
  ...over,
});

const footer = (s: ShellDownloadStatus, over: Record<string, unknown> = {}) => {
  const fns = {
    onOpenActivity: jest.fn(),
    onOpenClients: jest.fn(),
    onOpenApiReference: jest.fn(),
  };
  const el = (
    <SidebarFooter
      status={s}
      version="1.1.1"
      commit="9222b51c"
      updateAvailable={false}
      {...fns}
      {...over}
    />
  );
  return { el, fns };
};

describe('SidebarFooter', () => {
  it('active: count, speed, first title and progress; opens Activity', async () => {
    const { el, fns } = footer(
      status({
        state: 'active',
        count: 2,
        speed: 4.2 * 1024 * 1024,
        title: 'Chainsaw Man Vol. 18',
        progress: 0.64,
      }),
    );
    const v = await renderKit(el);
    expect(v.getByText('2 downloading')).toBeTruthy();
    expect(v.getByText('4.2 MiB/s')).toBeTruthy();
    expect(v.getByText('Chainsaw Man Vol. 18')).toBeTruthy();
    expect(v.getByText('64%')).toBeTruthy();
    await fireEvent.press(v.getByTestId('sidebar-downloads'));
    expect(fns.onOpenActivity).toHaveBeenCalled();
    expect(fns.onOpenClients).not.toHaveBeenCalled();
  });

  it('idle: names the connected client', async () => {
    const v = await renderKit(footer(status({ clientName: 'rTorrent' })).el);
    expect(v.getByText('rTorrent connected')).toBeTruthy();
    expect(v.getByText('Idle · queue empty')).toBeTruthy();
  });

  it('no client: a warn card that opens the download client settings', async () => {
    const { el, fns } = footer(status({ state: 'none', clientName: null }));
    const v = await renderKit(el);
    expect(v.getByText('No download client')).toBeTruthy();
    await fireEvent.press(v.getByTestId('sidebar-downloads'));
    expect(fns.onOpenClients).toHaveBeenCalled();
  });

  it('unreachable client says so', async () => {
    const { el, fns } = footer(status({ state: 'down' }));
    const v = await renderKit(el);
    expect(v.getByText('Download client unreachable')).toBeTruthy();
    await fireEvent.press(v.getByTestId('sidebar-downloads'));
    expect(fns.onOpenClients).toHaveBeenCalled();
  });

  it('version card: version, commit, API reference; update available changes the label', async () => {
    const { el, fns } = footer(status());
    const v = await renderKit(el);
    expect(v.getByText('v1.1.1')).toBeTruthy();
    expect(v.getByText('9222b51c')).toBeTruthy();
    expect(v.getByTestId('sidebar-version').props.accessibilityLabel).toBe('Up to date');
    await fireEvent.press(v.getByTestId('sidebar-api-reference'));
    expect(fns.onOpenApiReference).toHaveBeenCalled();
    const up = await renderKit(footer(status(), { updateAvailable: true }).el);
    expect(up.getByTestId('sidebar-version').props.accessibilityLabel).toBe('Update available');
  });

  it('has nothing else: no server or online line', async () => {
    const v = await renderKit(footer(status()).el);
    expect(v.queryByText(/connected$/i)).toBeTruthy(); // the client line only
    expect(v.queryByText('Online')).toBeNull();
    expect(v.queryByText('Offline')).toBeNull();
  });
});

describe('summarizeDownloads', () => {
  const dl = (over: Record<string, unknown>) => ({
    id: 1,
    qbtHash: 'h',
    status: 'downloading',
    addedAt: '2026-11-23',
    completedAt: null,
    importedAt: null,
    error: null,
    release: { id: 1, title: 'Release A', indexerGuid: 'g' },
    series: { id: 5, title: 'Chainsaw Man' },
    ...over,
  });
  const parse = (downloads: unknown[], torrent?: unknown) =>
    DownloadsResponse.parse({ downloads, ...(torrent ? { clients: { torrent } } : {}) });

  it('aggregates downloading and queued, takes the first downloading title and progress', () => {
    const s = summarizeDownloads(
      parse([
        dl({ id: 1, status: 'queued', progress: 0, downloadSpeed: 0 }),
        dl({ id: 2, progress: 0.5, downloadSpeed: 1000 }),
        dl({ id: 3, progress: 0.2, downloadSpeed: 500 }),
        dl({ id: 4, status: 'imported' }),
      ]),
    );
    expect(s).toMatchObject({
      state: 'active',
      count: 3,
      speed: 1500,
      title: 'Chainsaw Man',
      progress: 0.5,
    });
  });

  it('falls back to the release title', () => {
    const s = summarizeDownloads(parse([dl({ series: null })]));
    expect(s.title).toBe('Release A');
  });

  it('idle, unreachable and not configured', () => {
    expect(
      summarizeDownloads(parse([], { client: 'qbittorrent', state: 'ok', error: null })),
    ).toMatchObject({ state: 'idle', clientName: 'qBittorrent' });
    expect(
      summarizeDownloads(parse([], { client: 'rtorrent', state: 'unreachable', error: 'x' })).state,
    ).toBe('down');
    expect(
      summarizeDownloads(parse([], { client: null, state: 'not-configured', error: null })).state,
    ).toBe('none');
    expect(summarizeDownloads(parse([])).state).toBe('idle');
  });

  it('active wins over a down client', () => {
    expect(
      summarizeDownloads(
        parse([dl({})], { client: 'qbittorrent', state: 'unreachable', error: null }),
      ).state,
    ).toBe('active');
  });
});

describe('AccountMenu', () => {
  const props = () => ({
    open: true,
    onClose: jest.fn(),
    name: 'Paul',
    email: 'paul@example.com',
    role: 'admin' as const,
    serverHost: 'bookkeeprr.example.com',
    online: true,
    onNavigate: jest.fn(),
    onSignOut: jest.fn(),
  });

  it('iPad: identity, role, server, shortcuts naming this iPad, sign out', async () => {
    const p = props();
    const v = await renderKit(<AccountMenu {...p} />);
    expect(v.getByText('Paul')).toBeTruthy();
    expect(v.getByTestId('account-email')).toHaveTextContent('paul@example.com');
    expect(v.getByTestId('account-role')).toBeTruthy();
    expect(v.getByText('bookkeeprr.example.com')).toBeTruthy();
    expect(v.getByText('Connected')).toBeTruthy();
    expect(v.getByText('Downloads on this iPad')).toBeTruthy();
    await fireEvent.press(v.getByTestId('account-profile'));
    expect(p.onClose).toHaveBeenCalled();
    expect(p.onNavigate).toHaveBeenCalledWith('profile');
    await fireEvent.press(v.getByTestId('account-pair'));
    expect(p.onNavigate).toHaveBeenCalledWith('pair');
    await fireEvent.press(v.getByTestId('account-sign-out'));
    expect(p.onSignOut).toHaveBeenCalled();
  });

  it('Android: "this tablet", offline state, M3 sign-out pill', async () => {
    const p = { ...props(), online: false, role: 'user' as const };
    const v = await renderKit(<AccountMenu {...p} />, 'android');
    expect(v.getByText('Downloads on this tablet')).toBeTruthy();
    expect(v.getByText('Offline')).toBeTruthy();
    expect(v.getByText('Member')).toBeTruthy();
    expect(styleOf(v.getByTestId('account-sign-out')).borderRadius).toBe(24);
    await fireEvent.press(v.getByTestId('account-downloads'));
    expect(p.onNavigate).toHaveBeenCalledWith('downloads');
    await fireEvent.press(v.getByTestId('account-sign-out'));
    expect(p.onSignOut).toHaveBeenCalled();
  });

  it('is not rendered while closed', async () => {
    const v = await renderKit(<AccountMenu {...props()} open={false} />);
    expect(v.queryByText('Paul')).toBeNull();
    expect(T.primary).toBeTruthy();
  });
});

// iOS wording follows the iPad idiom only; these suites simulate an iPad by window size.
beforeEach(() => (isTabletDevice as jest.Mock).mockReturnValue(true));
afterEach(() => (isTabletDevice as jest.Mock).mockReturnValue(false));
