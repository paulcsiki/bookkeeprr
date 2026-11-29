import { todayUtc, ymd } from '@/lib/calendar';

// todayUtc() is the device's local calendar date expressed as a UTC-midnight
// Date (release dates are calendar dates). Using the UTC date instead puts a
// New York evening on "tomorrow" and a Tokyo morning on "yesterday".
//
// Jest's sandboxed process.env doesn't reach the host's TZ, so the device
// timezone is simulated by pointing the local-date getters at Intl.
function simulateTimezone(timeZone: string) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  });
  const part = (d: Date, type: 'year' | 'month' | 'day') =>
    Number(fmt.formatToParts(d).find((p) => p.type === type)!.value);
  jest.spyOn(Date.prototype, 'getFullYear').mockImplementation(function (this: Date) {
    return part(this, 'year');
  });
  jest.spyOn(Date.prototype, 'getMonth').mockImplementation(function (this: Date) {
    return part(this, 'month') - 1;
  });
  jest.spyOn(Date.prototype, 'getDate').mockImplementation(function (this: Date) {
    return part(this, 'day');
  });
}

describe('todayUtc in non-UTC timezones', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('keeps the local date on a New York evening (UTC is already tomorrow)', () => {
    // 2026-03-10 21:30 EDT == 2026-03-11 01:30 UTC
    jest.useFakeTimers({ now: new Date('2026-03-11T01:30:00.000Z') });
    simulateTimezone('America/New_York');
    expect(ymd(todayUtc())).toBe('2026-03-10');
    expect(todayUtc().toISOString()).toBe('2026-03-10T00:00:00.000Z');
  });

  it('keeps the local date on a Tokyo morning (UTC is still yesterday)', () => {
    // 2026-03-11 07:00 JST == 2026-03-10 22:00 UTC
    jest.useFakeTimers({ now: new Date('2026-03-10T22:00:00.000Z') });
    simulateTimezone('Asia/Tokyo');
    expect(ymd(todayUtc())).toBe('2026-03-11');
  });
});
