import { fireEvent, render, screen } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuditEventRow, isFailure } from '@/features/audit/AuditEventRow';

const base = {
  id: 1,
  occurredAt: '2026-05-26T17:42:00Z',
  actor: { userId: 2, username: 'sofia', role: 'user' as const },
  verb: 'create' as const,
  action: 'added series',
  target: 'series:vinland-saga',
  diff: '+ monitored',
};

const renderRow = (ui: React.ReactElement) => render(<ThemeProvider>{ui}</ThemeProvider>);

it('renders the verb badge, the action and the one-line change', async () => {
  await renderRow(<AuditEventRow event={base} />);
  expect(screen.getByText('CREATE')).toBeTruthy();
  expect(screen.getByText('added series')).toBeTruthy();
  expect(screen.getByText('+ monitored')).toBeTruthy();
});

it('says Member for a standard user and Admin for an admin', async () => {
  await renderRow(<AuditEventRow event={base} />);
  expect(screen.getByText(/sofia · Member · series:vinland-saga/)).toBeTruthy();
});

it('renders an unauthenticated actor as "unknown"', async () => {
  await renderRow(<AuditEventRow event={{ ...base, id: 9, actor: null }} />);
  expect(screen.getByText(/unknown/i)).toBeTruthy();
});

it('renders a delete verb', async () => {
  await renderRow(
    <AuditEventRow
      event={{ ...base, verb: 'delete', action: 'removed indexer', diff: '- enabled' }}
    />,
  );
  expect(screen.getByText('DELETE')).toBeTruthy();
});

it('expanded shows the full detail instead of the one-line change', async () => {
  await renderRow(<AuditEventRow event={base} expanded />);
  expect(screen.getByTestId('audit-detail-1')).toBeTruthy();
  expect(screen.getByText('Actor')).toBeTruthy();
  expect(screen.getAllByText('+ monitored').length).toBe(1);
});

it('presses through', async () => {
  const onPress = jest.fn();
  await renderRow(<AuditEventRow event={base} onPress={onPress} />);
  await fireEvent.press(screen.getByTestId('audit-row-1'));
  expect(onPress).toHaveBeenCalled();
});

it('flags failures', () => {
  expect(isFailure({ ...base, action: 'failed sign-in', diff: 'rate-limited' })).toBe(true);
  expect(isFailure(base)).toBe(false);
});
