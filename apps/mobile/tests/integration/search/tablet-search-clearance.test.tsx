import { StyleSheet } from 'react-native';
import { render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';
import { KitPlatformProvider, TabBarInsetProvider } from '@/components/kit';
import TabletSearchScreen from '@/features/search/TabletSearchScreen';

jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 1180, height: 820 }),
}));
jest.mock('@/features/search/DiscoverScope', () => ({ DiscoverScope: () => null }));
jest.mock('@/features/search/LibraryScope', () => ({ LibraryScope: () => null }));

async function mount(mini: number) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <KitPlatformProvider platform="ios">
            <TabBarInsetProvider value={mini > 0 ? { overlay: mini } : null}>
              <TabletSearchScreen />
            </TabBarInsetProvider>
          </KitPlatformProvider>
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
  await waitFor(() => expect(screen.getByTestId('search-scroll')).toBeTruthy());
  return StyleSheet.flatten(screen.getByTestId('search-scroll').props.contentContainerStyle)
    .paddingBottom as number;
}

describe('tablet Search bottom clearance', () => {
  it('keeps 64 without a mini player', async () => {
    expect(await mount(0)).toBe(64);
  });

  it('ends clear of the audiobook mini player', async () => {
    expect(await mount(98)).toBe(98 + 16);
  });
});
