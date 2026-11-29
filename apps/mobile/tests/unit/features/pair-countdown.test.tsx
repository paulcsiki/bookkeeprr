import { render, screen } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { PAIR_CODE_TTL_MS, REFRESH_THRESHOLD_MS } from '@bookkeeprr/logic';
import {
  PairCountdown,
  countdownAnnouncement,
  countdownTone,
} from '@/features/settings/PairCountdown';

// The ring and the per-second label are hidden from screen readers (the
// polite live region speaks instead), so queries must opt in to see them.
const HIDDEN = { includeHiddenElements: true };

async function renderAt(remainingMs: number) {
  return render(
    <ThemeProvider>
      <PairCountdown remainingMs={remainingMs} totalMs={PAIR_CODE_TTL_MS} />
    </ThemeProvider>,
  );
}

it('shows M:SS in the ring and the long form beside it', async () => {
  await renderAt(299_000);
  expect(screen.getByTestId('pair-countdown-time', HIDDEN).props.children).toBe('4:59');
  expect(screen.getByText('Code expires in 4 min 59 sec', HIDDEN)).toBeTruthy();
});

it('clamps a negative remaining time to 0:00', async () => {
  await renderAt(-5_000);
  expect(screen.getByTestId('pair-countdown-time', HIDDEN).props.children).toBe('0:00');
  expect(screen.getByText('Code expires in 0 sec', HIDDEN)).toBeTruthy();
});

it('picks the warn tone above the refresh threshold and err at or below it', () => {
  expect(countdownTone(REFRESH_THRESHOLD_MS + 1)).toBe('warn');
  expect(countdownTone(REFRESH_THRESHOLD_MS)).toBe('err');
  expect(countdownTone(-1)).toBe('err');
});

it('changes the arc stroke when it crosses the threshold', async () => {
  const { rerender } = await renderAt(REFRESH_THRESHOLD_MS + 1_000);
  const warnStroke = JSON.stringify(screen.getByTestId('pair-countdown-arc', HIDDEN).props.stroke);
  await rerender(
    <ThemeProvider>
      <PairCountdown remainingMs={REFRESH_THRESHOLD_MS} totalMs={PAIR_CODE_TTL_MS} />
    </ThemeProvider>,
  );
  const errStroke = JSON.stringify(screen.getByTestId('pair-countdown-arc', HIDDEN).props.stroke);
  expect(warnStroke).not.toBe(errStroke);
});

it('announces politely, rounded up to the minute', async () => {
  await renderAt(299_000);
  const live = screen.getByTestId('pair-countdown-live');
  expect(live.props.accessibilityLiveRegion).toBe('polite');
  expect(live.props.children).toBe('Code expires in about 5 minutes');
});

it('speaks whole minutes', () => {
  expect(countdownAnnouncement(299_000)).toBe('Code expires in about 5 minutes');
  expect(countdownAnnouncement(60_000)).toBe('Code expires in about 1 minute');
  expect(countdownAnnouncement(1_000)).toBe('Code expires in about 1 minute');
  expect(countdownAnnouncement(0)).toBe('Code expired');
});

describe('iOS announcements', () => {
  const prevOS = Platform.OS;
  let announce: jest.SpyInstance;
  beforeEach(() => {
    announce = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => {});
  });
  afterEach(() => {
    (Platform as { OS: string }).OS = prevOS;
    announce.mockRestore();
  });

  // Announcements from the initial mount are checked separately; clear the spy
  // after it so each test only sees what the tick itself announced.
  async function tick(from: number, to: number) {
    const { rerender } = await renderAt(from);
    announce.mockClear();
    await rerender(
      <ThemeProvider>
        <PairCountdown remainingMs={to} totalMs={PAIR_CODE_TTL_MS} />
      </ThemeProvider>,
    );
  }

  it('does not announce on first mount', async () => {
    (Platform as { OS: string }).OS = 'ios';
    await renderAt(299_000);
    expect(announce).not.toHaveBeenCalledWith('Code expires in about 5 minutes');
  });

  it('announces when the rounded minute changes, not every second', async () => {
    (Platform as { OS: string }).OS = 'ios';
    await tick(299_000, 298_000);
    expect(announce).not.toHaveBeenCalled();
    await tick(241_000, 239_000);
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith('Code expires in about 4 minutes');
  });

  it('leaves Android to the live region', async () => {
    (Platform as { OS: string }).OS = 'android';
    await tick(241_000, 239_000);
    expect(announce).not.toHaveBeenCalled();
  });
});
