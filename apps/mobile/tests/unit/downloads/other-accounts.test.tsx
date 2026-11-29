/** MP7-5: the "Downloads from other accounts on this device" row and its Remove. */
import { Alert, type AlertButton } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { OtherAccountsDownloads } from '@/features/downloads/OtherAccountsDownloads';

const mockOther = jest.fn();
const mockRemove = jest.fn();
jest.mock('@/state/readerDownloadsStore', () => ({
  otherAccountsDownloads: () => mockOther(),
  removeOtherAccountsDownloads: () => mockRemove(),
}));

const mount = () =>
  render(
    <ThemeProvider>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <OtherAccountsDownloads />
      </QueryClientProvider>
    </ThemeProvider>,
  );

beforeEach(() => {
  mockOther.mockReset();
  mockRemove.mockReset().mockResolvedValue(undefined);
});

it('shows the size of other accounts’ downloads and removes them after a confirm', async () => {
  mockOther.mockResolvedValue({ bytes: 5 * 1024 * 1024, slugs: ['@a'] });
  const alert = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
    (buttons as AlertButton[]).find((b) => b.style === 'destructive')?.onPress?.();
  });
  await mount();
  await waitFor(() => expect(screen.getByTestId('downloads-other-accounts')).toBeTruthy());
  expect(screen.getByText(/Downloads from other accounts on this device/)).toBeTruthy();
  expect(screen.getByText('5.0 MiB')).toBeTruthy();
  await act(async () => {
    await fireEvent.press(screen.getByTestId('btn-downloads-other-accounts-remove'));
  });
  await waitFor(() => expect(mockRemove).toHaveBeenCalledTimes(1));
  alert.mockRestore();
});

it('nothing when no other account has downloads here', async () => {
  mockOther.mockResolvedValue({ bytes: 0, slugs: [] });
  await mount();
  await act(async () => {
    await Promise.resolve();
  });
  expect(screen.queryByTestId('downloads-other-accounts')).toBeNull();
});

it('R10-3: nothing when the other folders hold only their owner files', async () => {
  mockOther.mockResolvedValue({ bytes: 0, slugs: ['@a', '@b'] });
  await mount();
  await act(async () => {
    await Promise.resolve();
  });
  expect(screen.queryByTestId('downloads-other-accounts')).toBeNull();
});
