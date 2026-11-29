import { render, screen, fireEvent } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { getVersionEntry } from '@/lib/changelog';
import { ChangelogModal } from '@/features/updates/ChangelogModal';

const entry = {
  version: '0.1.0',
  date: '2026.05.26',
  summary: 'first release',
  sections: [{ kind: 'feat' as const, label: 'Added', items: ['onboarding'] }],
};

it('renders hero + sections + Got it CTA', async () => {
  const onDismiss = jest.fn();
  await render(
    <ThemeProvider>
      <ChangelogModal entry={entry} previousVersion={null} onDismiss={onDismiss} />
    </ThemeProvider>,
  );
  expect(screen.getByText("What's new")).toBeTruthy();
  expect(screen.getByText('UPDATE INSTALLED')).toBeTruthy();
  expect(screen.getByText('onboarding')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('btn-changelog-dismiss'));
  expect(onDismiss).toHaveBeenCalled();
});

it('shows "upgraded from vX" line when previousVersion is set', async () => {
  await render(
    <ThemeProvider>
      <ChangelogModal entry={entry} previousVersion="0.0.9" onDismiss={() => {}} />
    </ThemeProvider>,
  );
  expect(screen.getByText(/upgraded from/i)).toBeTruthy();
  expect(screen.getByText(/v0\.0\.9/)).toBeTruthy();
});

it('renders the real 1.2.0 entry: Security first, every bullet present', async () => {
  const real = getVersionEntry('1.2.0')!;
  await render(
    <ThemeProvider>
      <ChangelogModal entry={real} previousVersion="1.1.1" onDismiss={() => {}} />
    </ThemeProvider>,
  );
  expect(screen.getByText('v1.2.0')).toBeTruthy();
  expect(screen.getByText(/upgraded from/i)).toBeTruthy();
  expect(screen.getByText(/SECURITY · 2/)).toBeTruthy();
  expect(screen.getByText(/Includes a security fix/)).toBeTruthy();
  for (const sec of real.sections) {
    expect(
      screen.getByText(new RegExp(`^${sec.label.toUpperCase()} · ${sec.items.length}$`)),
    ).toBeTruthy();
    for (const item of sec.items) expect(screen.getByText(item)).toBeTruthy();
  }
});

it('pads the footer by the bottom safe-area inset so Got it clears the system bar', async () => {
  await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 400, height: 800 },
        insets: { top: 24, left: 0, right: 0, bottom: 48 },
      }}
    >
      <ThemeProvider>
        <ChangelogModal entry={entry} previousVersion={null} onDismiss={() => {}} />
      </ThemeProvider>
    </SafeAreaProvider>,
  );
  expect(screen.getByTestId('changelog-footer')).toHaveStyle({ paddingBottom: 64 });
});
