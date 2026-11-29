/**
 * Home "Update available" row (MP-6): shows the newest store build, Install
 * opens the store link, and a dismissal holds until a newer build is out.
 */
import { Linking } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { HomeUpdateRow, UPDATE_DISMISSED_KEY } from '@/features/updates/HomeUpdateRow';

let mockUpdate = {
  available: true,
  mobile: '1.1.1',
  latest: '1.2.0' as string | null,
  storeUrl: 'https://apps.apple.com/app/x',
  isLoading: false,
};
jest.mock('@/api/hooks/useUpdateAvailable', () => ({
  useUpdateAvailable: () => mockUpdate,
}));

const mount = () =>
  render(
    <ThemeProvider>
      <HomeUpdateRow onOpenChangelog={() => {}} />
    </ThemeProvider>,
  );

beforeEach(async () => {
  await AsyncStorage.clear();
  mockUpdate = { ...mockUpdate, available: true, latest: '1.2.0' };
});

it('shows the store build and Install opens the store link', async () => {
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  await mount();
  await waitFor(() => expect(screen.getByTestId('update-banner')).toBeTruthy());
  expect(screen.getByText('v1.2.0')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('btn-update-install'));
  expect(open).toHaveBeenCalledWith('https://apps.apple.com/app/x');
  open.mockRestore();
});

it('a dismissed build stays hidden', async () => {
  await AsyncStorage.setItem(UPDATE_DISMISSED_KEY, '1.2.0');
  await mount();
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
  expect(screen.queryByTestId('update-banner')).toBeNull();
});

it('a newer build than the dismissed one shows again', async () => {
  await AsyncStorage.setItem(UPDATE_DISMISSED_KEY, '1.2.0');
  mockUpdate = { ...mockUpdate, latest: '1.3.0' };
  await mount();
  await waitFor(() => expect(screen.getByTestId('update-banner')).toBeTruthy());
});

it('nothing without an update', async () => {
  mockUpdate = { ...mockUpdate, available: false, latest: null };
  await mount();
  expect(screen.queryByTestId('update-banner')).toBeNull();
});
