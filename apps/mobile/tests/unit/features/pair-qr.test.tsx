import { render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { PairQr, qrPath } from '@/features/settings/PairQr';

const LINK = 'bookkeeprr://pair?u=https%3A%2F%2Fbk.example.com&c=abc_123';

it('builds a non-empty module path for a known payload', () => {
  const { path, size } = qrPath(LINK);
  expect(path.length).toBeGreaterThan(0);
  expect(path.startsWith('M')).toBe(true);
  // Version 3 or 4 at level M for this length, plus a 2-module quiet zone each side.
  expect(size).toBeGreaterThanOrEqual(25 + 4);
});

it('is deterministic for the same payload and differs for another', () => {
  expect(qrPath(LINK).path).toBe(qrPath(LINK).path);
  expect(qrPath(`${LINK}x`).path).not.toBe(qrPath(LINK).path);
});

it('renders the QR square with its testID', async () => {
  await render(
    <ThemeProvider>
      <PairQr value={LINK} />
    </ThemeProvider>,
  );
  expect(screen.getByTestId('pair-qr')).toBeTruthy();
});

it('renders the placeholder instead of a QR when there is no value', async () => {
  await render(
    <ThemeProvider>
      <PairQr value={null} placeholder="invalid url" />
    </ThemeProvider>,
  );
  expect(screen.queryByTestId('pair-qr')).toBeNull();
  expect(screen.getByText('invalid url')).toBeTruthy();
});
