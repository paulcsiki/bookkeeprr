import { fireEvent, screen } from '@testing-library/react-native';
import { CustomizeSheet } from '@/features/dashboard/CustomizeSheet';
import { GoalsSheet } from '@/features/dashboard/GoalsSheet';
import { AccountSheet } from '@/features/dashboard/AccountSheet';
import { DEFAULT_ORDER, SOCIAL_ORDER, mergePrefs } from '@/features/dashboard/model';
import { renderKit } from '../components/kit/helpers';

describe('CustomizeSheet', () => {
  it('Household preset reorders and enables everything; Done saves it', async () => {
    const onSave = jest.fn();
    const onClose = jest.fn();
    await renderKit(
      <CustomizeSheet
        open
        prefs={mergePrefs({ enabled: { feed: false } })}
        onClose={onClose}
        onSave={onSave}
      />,
    );
    await fireEvent.press(screen.getByTestId('customize-preset-household'));
    await fireEvent.press(screen.getByTestId('sheet-done'));
    expect(onSave.mock.calls[0][0].order).toEqual(SOCIAL_ORDER);
    expect(onSave.mock.calls[0][0].enabled.feed).toBe(true);
    expect(onClose).toHaveBeenCalled();
  });

  it('Reset to default restores the canonical order', async () => {
    const onSave = jest.fn();
    await renderKit(
      <CustomizeSheet
        open
        prefs={mergePrefs({ order: SOCIAL_ORDER, enabled: { goals: false } })}
        onClose={jest.fn()}
        onSave={onSave}
      />,
      'android',
    );
    await fireEvent.press(screen.getByTestId('customize-reset'));
    await fireEvent.press(screen.getByTestId('sheet-done'));
    expect(onSave.mock.calls[0][0].order).toEqual(DEFAULT_ORDER);
    expect(onSave.mock.calls[0][0].enabled.goals).toBe(true);
  });

  it('the first row cannot move up, the last cannot move down', async () => {
    await renderKit(
      <CustomizeSheet open prefs={mergePrefs(null)} onClose={jest.fn()} onSave={jest.fn()} />,
    );
    expect(screen.getByTestId('customize-up-continue').props.accessibilityState.disabled).toBe(
      true,
    );
    expect(screen.getByTestId('customize-down-recent').props.accessibilityState.disabled).toBe(
      true,
    );
  });

  it('closing without Done does not save', async () => {
    const onSave = jest.fn();
    const onClose = jest.fn();
    await renderKit(
      <CustomizeSheet open prefs={mergePrefs(null)} onClose={onClose} onSave={onSave} />,
    );
    await fireEvent.press(screen.getByTestId('customize-feed'));
    await fireEvent.press(screen.getByTestId('sheet-close'));
    expect(onClose).toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe('GoalsSheet', () => {
  it('with no goals the yearly goal starts on; Save sends the rest as null', async () => {
    const onSave = jest.fn();
    await renderKit(<GoalsSheet open goals={{}} year={2026} onClose={jest.fn()} onSave={onSave} />);
    await fireEvent.press(screen.getByTestId('goal-yearly-inc'));
    await fireEvent.press(screen.getByTestId('sheet-done'));
    expect(onSave).toHaveBeenCalledWith({ yearlyBooks: 53, weeklyMinutes: null, streakDays: null });
  });

  it('weekly steps by 15 minutes and quick picks set the value', async () => {
    const onSave = jest.fn();
    await renderKit(
      <GoalsSheet
        open
        goals={{ yearlyBooks: null, weeklyMinutes: 180, streakDays: null }}
        year={2026}
        onClose={jest.fn()}
        onSave={onSave}
      />,
      'android',
    );
    await fireEvent.press(screen.getByTestId('goal-weekly-dec'));
    await fireEvent.press(screen.getByTestId('sheet-done'));
    expect(onSave).toHaveBeenLastCalledWith({
      yearlyBooks: null,
      weeklyMinutes: 165,
      streakDays: null,
    });
    await fireEvent.press(screen.getByTestId('goal-weekly-pick-60'));
    await fireEvent.press(screen.getByTestId('sheet-done'));
    expect(onSave).toHaveBeenLastCalledWith({
      yearlyBooks: null,
      weeklyMinutes: 60,
      streakDays: null,
    });
  });
});

describe('AccountSheet', () => {
  const props = {
    open: true,
    onClose: jest.fn(),
    name: 'Alex',
    email: 'alex@example.com',
    serverHost: 'books.example.com',
    online: true,
  };

  it('shows your own email, the role and the server; rows navigate', async () => {
    const onNavigate = jest.fn();
    await renderKit(
      <AccountSheet {...props} role="user" onNavigate={onNavigate} onSignOut={jest.fn()} />,
    );
    expect(screen.getByText('alex@example.com')).toBeTruthy();
    expect(screen.getByText('Member')).toBeTruthy();
    expect(screen.getByText('books.example.com')).toBeTruthy();
    expect(screen.getByText('Connected')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('account-appearance'));
    expect(onNavigate).toHaveBeenCalledWith('appearance');
  });

  it('Sign out asks the screen to confirm', async () => {
    const onSignOut = jest.fn();
    await renderKit(
      <AccountSheet
        {...props}
        role="admin"
        online={false}
        onNavigate={jest.fn()}
        onSignOut={onSignOut}
      />,
    );
    expect(screen.getByText('Admin')).toBeTruthy();
    expect(screen.getByText('Offline')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('account-sign-out'));
    expect(onSignOut).toHaveBeenCalled();
  });
});
