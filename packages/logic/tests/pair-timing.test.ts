import { describe, it, expect } from 'vitest';
import {
  PAIR_CODE_TTL_MS,
  REFRESH_THRESHOLD_MS,
  shouldRefresh,
  formatCountdown,
  formatCountdownLong,
} from '../src/pair-timing';

describe('constants', () => {
  it('pair code lives five minutes and refreshes in the last minute', () => {
    expect(PAIR_CODE_TTL_MS).toBe(300_000);
    expect(REFRESH_THRESHOLD_MS).toBe(60_000);
  });
});

describe('shouldRefresh', () => {
  it('is false with plenty of time left', () => {
    expect(shouldRefresh(1_000_000, 1_000_000 - 120_000)).toBe(false);
  });
  it('is true at exactly the threshold', () => {
    expect(shouldRefresh(1_000_000, 1_000_000 - REFRESH_THRESHOLD_MS)).toBe(true);
  });
  it('is true once expired', () => {
    expect(shouldRefresh(1_000_000, 1_000_001)).toBe(true);
  });
});

describe('formatCountdown', () => {
  it('formats minutes and zero-padded seconds', () => {
    expect(formatCountdown(272_000)).toBe('4:32');
  });
  it('pads single-digit seconds', () => {
    expect(formatCountdown(65_000)).toBe('1:05');
  });
  it('clamps a negative remainder', () => {
    expect(formatCountdown(-5_000)).toBe('0:00');
  });
});

describe('formatCountdownLong', () => {
  it('spells out minutes and seconds', () => {
    expect(formatCountdownLong(299_000)).toBe('4 min 59 sec');
  });
  it('keeps zero seconds on a whole minute', () => {
    expect(formatCountdownLong(60_000)).toBe('1 min 0 sec');
  });
  it('drops minutes under a minute', () => {
    expect(formatCountdownLong(59_000)).toBe('59 sec');
  });
  it('clamps zero and negative', () => {
    expect(formatCountdownLong(0)).toBe('0 sec');
    expect(formatCountdownLong(-5_000)).toBe('0 sec');
  });
});
