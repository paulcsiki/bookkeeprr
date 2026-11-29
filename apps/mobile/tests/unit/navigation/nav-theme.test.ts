import { readFileSync } from 'fs';
import { join } from 'path';
import { navTheme } from '@/navigation/navTheme';
import { tokens } from '@/theme/tokens';

describe('navTheme (feeds the native iOS tab bar colorScheme)', () => {
  it('dark scheme is a dark navigation theme with the app colours', () => {
    const t = tokens.tsundoku.dark;
    const th = navTheme('dark', t);
    expect(th.dark).toBe(true);
    expect(th.colors.background).toBe(t.bg);
    expect(th.colors.primary).toBe(t.primary);
  });
  it('light scheme is a light navigation theme', () => {
    const t = tokens.tsundoku.light;
    const th = navTheme('light', t);
    expect(th.dark).toBe(false);
    expect(th.colors.background).toBe(t.bg);
  });
});

it('the root NavigationContainer is given the theme (no light default behind a dark app)', () => {
  const src = readFileSync(
    join(__dirname, '..', '..', '..', 'src', 'navigation', 'RootNavigator.tsx'),
    'utf8',
  );
  expect(src).toMatch(/<NavigationContainer[^>]*theme=\{navTheme\(scheme, t\)\}/);
});
