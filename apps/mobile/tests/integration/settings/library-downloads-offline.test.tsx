import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { useConnectivity } from '@/state/connectivityStore';
import { useToasts } from '@/state/toastStore';

// Offline-branch and gated-write coverage for the library and downloads
// settings pages. The data hooks are mocked (so no real request flips
// connectivity through the passive-reachability trap) and connectivity is
// driven through `useConnectivity.setState`. Every page here shares the same
// two behaviours: nothing loaded and offline shows the offline state, and a
// dirty form offline cannot save (the save bar says why).

jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({ goBack: jest.fn(), navigate: jest.fn(), getParent: jest.fn() }),
  };
});

const mockStorageQ = jest.fn();
const mockStorageSave = jest.fn();
const mockGrabQ = jest.fn();
const mockMatcherQ = jest.fn();
const mockGrabSave = jest.fn();
const mockHkQ = jest.fn();
const mockHkSave = jest.fn();
const mockNamingQ = jest.fn();
const mockNamingSave = jest.fn();
const mockImportScan = jest.fn();

const mockIdle = { mutateAsync: jest.fn(), mutate: jest.fn(), isPending: false, isError: false };

jest.mock('@/api/hooks', () => ({
  useMe: () => ({ data: { role: 'admin' } }),
  useStorage: () => mockStorageQ(),
  useSaveStorage: () => ({ ...mockIdle, mutateAsync: mockStorageSave }),
  useAutoGrab: () => mockGrabQ(),
  useMatcher: () => mockMatcherQ(),
  useSaveAutoGrab: () => ({ ...mockIdle, mutateAsync: mockGrabSave }),
  useSaveMatcherWeights: () => mockIdle,
  useHousekeeping: () => mockHkQ(),
  useSaveHousekeeping: () => ({ ...mockIdle, mutateAsync: mockHkSave }),
  useRunHousekeeping: () => mockIdle,
  useNamingTemplates: () => mockNamingQ(),
  useSaveNaming: () => ({ ...mockIdle, mutateAsync: mockNamingSave }),
  useImportScan: () => ({ ...mockIdle, mutate: mockImportScan, isPending: false, data: undefined }),
  useImportAdopt: () => mockIdle,
  useImportMatchSearch: () => ({ data: undefined, isFetching: false, isError: false }),
  defaultProfileId: () => 1,
  useQualityProfiles: () => ({
    data: [{ id: 1, name: 'Any' }],
    isSuccess: true,
    isError: false,
    refetch: jest.fn(),
  }),
  useJob: () => ({ data: undefined }),
  useLibraryGroups: () => ({ data: undefined }),
}));

import Storage from '@/screens/settings/Storage';
import AutoGrab from '@/screens/settings/AutoGrab';
import Housekeeping from '@/screens/settings/Housekeeping';
import Naming from '@/screens/settings/Naming';
import LibraryScan from '@/screens/settings/LibraryScan';

function setOffline() {
  useConnectivity.setState({ deviceOnline: false, serverReachable: false });
}
const loading = { data: undefined, isLoading: true, isError: false, refetch: jest.fn() };
const loaded = (data: unknown) => ({ data, isLoading: false, isError: false, refetch: jest.fn() });

const STORAGE = {
  contentTypePaths: {
    manga: { libraryRoot: '/m', qbtCategory: 'm' },
    comic: { libraryRoot: '', qbtCategory: '' },
    light_novel: { libraryRoot: '', qbtCategory: '' },
    ebook: { libraryRoot: '', qbtCategory: '' },
    audiobook: { libraryRoot: '', qbtCategory: '' },
  },
  torrentCleanup: { mode: 'never', deleteFiles: false },
  imageCache: { enabled: false, dir: '' },
};
const WEIGHTS = {
  groupTopWeight: 100,
  groupStepDown: 10,
  batchBonus: 30,
  seederMultiplier: 5,
  trustedBonus: 10,
  remakePenalty: -15,
  minSeeders: 1,
};
const HOUSEKEEPING = {
  jobs: { terminalDays: 30, errorDays: 90 },
  backups: { daily: 14, monthlyDay1: 12 },
  visibility: { auditRetentionDays: 30, logRetentionDays: 7 },
  releases: { keepPerSeries: 30, olderThanDays: 90 },
};
const NAMING = {
  contentType: 'manga',
  templates: {
    series_folder: '{series_title}',
    volume: '{series_title} - v{volume:00} [{group}].{ext}',
    chapter: '{series_title} - c{chapter:000} [{group}].{ext}',
    batch: '{series_title} - c{chapter_range} [{group}].{ext}',
    volume_subfolder: '',
  },
};

const ui = (el: React.ReactElement) =>
  render(
    <ThemeProvider>
      <QueryClientProvider client={new QueryClient()}>{el}</QueryClientProvider>
    </ThemeProvider>,
  );
const press = async (id: string) => {
  await act(async () => {
    await fireEvent.press(screen.getByTestId(id));
  });
};

beforeEach(() => {
  [mockStorageSave, mockGrabSave, mockHkSave, mockNamingSave, mockImportScan].forEach((m) =>
    m.mockReset().mockResolvedValue({}),
  );
  useToasts.setState({ toasts: [] });
  mockStorageQ.mockReturnValue(loading);
  mockGrabQ.mockReturnValue(loading);
  mockMatcherQ.mockReturnValue(loading);
  mockHkQ.mockReturnValue(loading);
  mockNamingQ.mockReturnValue(loading);
});

describe('offline with nothing loaded', () => {
  it.each([
    ['Storage', <Storage key="s" />],
    ['AutoGrab', <AutoGrab key="a" />],
    ['Housekeeping', <Housekeeping key="h" />],
    ['Naming', <Naming key="n" />],
  ])('%s shows the offline state, not a spinner', async (_name, el) => {
    setOffline();
    await ui(el);
    await waitFor(() => expect(screen.getByTestId('settings-offline-state')).toBeTruthy());
    expect(screen.getByTestId('offline-banner')).toBeTruthy();
  });
});

describe('Storage', () => {
  it('offline with cached data: the form renders but Save is blocked', async () => {
    setOffline();
    mockStorageQ.mockReturnValue(loaded(STORAGE));
    await ui(<Storage />);
    await waitFor(() => expect(screen.getByTestId('storage-cache-enabled')).toBeTruthy());
    await press('storage-cache-enabled');
    expect(screen.getByText('Reconnect to save')).toBeTruthy();
    expect(screen.getByTestId('save-bar-save').props.accessibilityState.disabled).toBe(true);
    await press('save-bar-save');
    expect(mockStorageSave).not.toHaveBeenCalled();
  });

  it('online: Save fires the mutation', async () => {
    mockStorageQ.mockReturnValue(loaded(STORAGE));
    await ui(<Storage />);
    await waitFor(() => expect(screen.getByTestId('storage-cache-enabled')).toBeTruthy());
    await press('storage-cache-enabled');
    await press('save-bar-save');
    expect(mockStorageSave).toHaveBeenCalledTimes(1);
  });
});

describe('AutoGrab', () => {
  beforeEach(() => {
    mockGrabQ.mockReturnValue(loaded({ dryRun: true }));
    mockMatcherQ.mockReturnValue(
      loaded({ weights: WEIGHTS, adultFilter: { enabled: true, blockedCategories: [] } }),
    );
  });

  it('offline with cached data: Save is blocked and never fires', async () => {
    setOffline();
    await ui(<AutoGrab />);
    await waitFor(() => expect(screen.getByTestId('autograb-dryrun')).toBeTruthy());
    await press('autograb-dryrun');
    expect(screen.getByText('Reconnect to save')).toBeTruthy();
    expect(screen.getByTestId('save-bar-save').props.accessibilityState.disabled).toBe(true);
    await press('save-bar-save');
    expect(mockGrabSave).not.toHaveBeenCalled();
  });

  it('online: Save fires the mutation with the new value', async () => {
    await ui(<AutoGrab />);
    await waitFor(() => expect(screen.getByTestId('autograb-dryrun')).toBeTruthy());
    await press('autograb-dryrun');
    await press('save-bar-save');
    expect(mockGrabSave).toHaveBeenCalledWith({ dryRun: false });
  });
});

describe('Housekeeping', () => {
  it('offline with cached data: Save is blocked, Run now is off', async () => {
    setOffline();
    mockHkQ.mockReturnValue(loaded(HOUSEKEEPING));
    await ui(<Housekeeping />);
    await waitFor(() => expect(screen.getByTestId('hk-backups-daily')).toBeTruthy());
    expect(screen.getByTestId('housekeeping-run').props.accessibilityState.disabled).toBe(true);
    await press('hk-backups-daily-inc');
    expect(screen.getByTestId('save-bar-save').props.accessibilityState.disabled).toBe(true);
    await press('save-bar-save');
    expect(mockHkSave).not.toHaveBeenCalled();
  });

  it('online: Save sends the changed section', async () => {
    mockHkQ.mockReturnValue(loaded(HOUSEKEEPING));
    await ui(<Housekeeping />);
    await waitFor(() => expect(screen.getByTestId('hk-backups-daily')).toBeTruthy());
    await press('hk-backups-daily-inc');
    await press('save-bar-save');
    expect(mockHkSave).toHaveBeenCalledWith({ daily: 15, monthlyDay1: 12 });
  });
});

describe('Naming', () => {
  it('offline with cached data: Save is blocked', async () => {
    setOffline();
    mockNamingQ.mockReturnValue(loaded(NAMING));
    await ui(<Naming />);
    await waitFor(() => expect(screen.getByTestId('naming-input-volume')).toBeTruthy());
    await act(async () => {
      await fireEvent.changeText(screen.getByTestId('naming-input-volume'), '{series_title}.{ext}');
    });
    expect(screen.getByText('Reconnect to save')).toBeTruthy();
    await press('save-bar-save');
    expect(mockNamingSave).not.toHaveBeenCalled();
  });
});

describe('Import from disk', () => {
  it('offline: Scan is off and never fires', async () => {
    setOffline();
    await ui(<LibraryScan />);
    await waitFor(() => expect(screen.getByTestId('import-folder')).toBeTruthy());
    expect(screen.getByTestId('import-scan').props.accessibilityState.disabled).toBe(true);
    await press('import-scan');
    expect(mockImportScan).not.toHaveBeenCalled();
  });
});
