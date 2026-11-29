import { render, screen, fireEvent } from '@testing-library/react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { tokens } from '@/theme/tokens';
import { ActivityTabs } from '@/features/activity/Tabs';

it('renders three tabs and fires onChange', async () => {
  const onChange = jest.fn();
  await render(
    <ThemeProvider>
      <ActivityTabs
        active="downloading"
        onChange={onChange}
        counts={{ downloading: 4, history: 142, blocked: 3 }}
      />
    </ThemeProvider>,
  );
  expect(screen.getByTestId('tab-downloading')).toBeTruthy();
  expect(screen.getByTestId('tab-history')).toBeTruthy();
  expect(screen.getByTestId('tab-blocked')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('tab-history'));
  expect(onChange).toHaveBeenCalledWith('history');
});

it('colours the Blocked count with the err token when above 0', async () => {
  await render(
    <ThemeProvider>
      <ActivityTabs
        active="downloading"
        onChange={jest.fn()}
        counts={{ downloading: 0, history: 0, blocked: 3 }}
      />
    </ThemeProvider>,
  );
  expect(screen.getByTestId('tab-blocked-count')).toHaveStyle({ color: tokens.tsundoku.dark.err });
});

it('keeps the Blocked count muted when zero', async () => {
  await render(
    <ThemeProvider>
      <ActivityTabs
        active="downloading"
        onChange={jest.fn()}
        counts={{ downloading: 0, history: 0, blocked: 0 }}
      />
    </ThemeProvider>,
  );
  expect(screen.getByTestId('tab-blocked-count')).not.toHaveStyle({
    color: tokens.tsundoku.dark.err,
  });
});
