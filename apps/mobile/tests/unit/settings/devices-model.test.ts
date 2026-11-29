import { activeLabel, describeUserAgent } from '@/features/settings/devices/model';

describe('describeUserAgent', () => {
  it.each([
    ['Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0', 'Firefox on Linux'],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
      'Safari on Mac',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
      'Chrome on Windows',
    ],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36 Edg/120.0',
      'Edge on Windows',
    ],
    [
      'Mozilla/5.0 (Linux; Android 14; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Mobile Safari/537.36',
      'Chrome on Android',
    ],
    ['bookkeeprr/1.1.1 (iPhone)', 'bookkeeprr app on iOS'],
  ])('%s', (ua, expected) => {
    expect(describeUserAgent(ua)).toBe(expected);
  });

  it('falls back for empty and unknown agents', () => {
    expect(describeUserAgent(null)).toBe('Unknown device');
    expect(describeUserAgent('  ')).toBe('Unknown device');
    expect(describeUserAgent('curl/8.0')).toBe('Unknown device');
  });
});

describe('activeLabel', () => {
  const now = Date.parse('2026-11-23T12:00:00Z');
  it.each([
    ['2026-11-23T11:59:50Z', 'Active just now'],
    ['2026-11-23T11:30:00Z', 'Active 30m ago'],
    ['2026-11-23T10:00:00Z', 'Active 2h ago'],
    ['2026-11-22T10:00:00Z', 'Active 1 day ago'],
    ['2026-11-20T12:00:00Z', 'Active 3 days ago'],
  ])('%s', (iso, expected) => {
    expect(activeLabel(iso, now)).toBe(expected);
  });
  it('is just "Active" for an unreadable date', () => {
    expect(activeLabel('nope', now)).toBe('Active');
  });
});
