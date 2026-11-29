/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { useTheme } from 'next-themes';
import { AccentModeLock, ModeProvider, ThemeProvider } from '@bookkeeprr/ui';

let systemLight = false;
const listeners = new Set<() => void>();

function installMatchMedia(): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return query.includes('light') ? systemLight : !systemLight;
    },
    media: query,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }));
}

let current: string | undefined;
function Probe(): null {
  current = useTheme().theme;
  return null;
}

function App(): React.JSX.Element {
  return (
    <ModeProvider>
      <ThemeProvider>
        <AccentModeLock />
        <Probe />
      </ThemeProvider>
    </ModeProvider>
  );
}

describe('AccentModeLock', () => {
  beforeEach(() => {
    localStorage.clear();
    listeners.clear();
    systemLight = false;
    installMatchMedia();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('falls back to Tsundoku when "Match system" switches Shiro into light mode', async () => {
    localStorage.setItem('bookkeeprr-mode', 'system');
    localStorage.setItem('bookkeeprr-theme', 'mono');
    render(<App />);
    await act(async () => {});
    expect(current).toBe('mono');

    systemLight = true;
    await act(async () => {
      for (const fn of listeners) fn();
    });
    expect(current).toBe('violet');
  });

  it('keeps Sumi for a stored light mode while the OS is dark', async () => {
    localStorage.setItem('bookkeeprr-mode', 'light');
    localStorage.setItem('bookkeeprr-theme', 'ink');
    render(<App />);
    await act(async () => {});
    expect(current).toBe('ink');
  });
});
