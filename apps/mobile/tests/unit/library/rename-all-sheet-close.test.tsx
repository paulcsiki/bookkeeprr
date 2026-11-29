import { fireEvent, render, screen } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RenameAllSheet } from '@/features/library/RenameAllSheet';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider } from '@/auth/AuthContext';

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

function mount(onClose: () => void) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <AuthProvider>
        <QueryClientProvider client={qc}>
          <RenameAllSheet open onClose={onClose} />
        </QueryClientProvider>
      </AuthProvider>
    </ThemeProvider>,
  );
}

describe('Rename all sheet dismissal (phone sheet has no close button)', () => {
  it('a tap on the scrim closes it', async () => {
    const onClose = jest.fn();
    await mount(onClose);
    await fireEvent.press(
      screen.getByTestId('rename-all-sheet-scrim', { includeHiddenElements: true }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('the hardware Back request closes it', async () => {
    const onClose = jest.fn();
    await mount(onClose);
    // The sheet's Modal forwards onRequestClose (Android Back) to onClose.
    await fireEvent(
      screen.getByTestId('rename-all-sheet-kav', { includeHiddenElements: true }),
      'requestClose',
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
