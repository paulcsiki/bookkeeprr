import {
  ACCESS_LABEL,
  expiresLabel,
  maskedKey,
  usedLabel,
} from '@/features/settings/personal/format';

const now = Date.parse('2026-11-23T12:00:00Z');

describe('usedLabel', () => {
  it.each([
    [null, 'Never used'],
    ['2026-11-23T11:59:40Z', 'Used just now'],
    ['2026-11-23T11:56:00Z', 'Used 4m ago'],
    ['2026-11-23T09:00:00Z', 'Used 3h ago'],
    ['2026-11-22T11:00:00Z', 'Used yesterday'],
    ['2026-11-18T12:00:00Z', 'Used 5 days ago'],
  ])('%s', (iso, expected) => {
    expect(usedLabel(iso, now)).toBe(expected);
  });
});

describe('expiresLabel', () => {
  it('formats a future date and flags a past one', () => {
    expect(expiresLabel('2027-02-03T00:00:00Z', now)).toBe('Expires Feb 3, 2027');
    expect(expiresLabel('2026-11-01T00:00:00Z', now)).toBe('Expired');
  });
});

it('names agent access and masks key prefixes', () => {
  expect(ACCESS_LABEL.full).toBe('Read and manage library');
  expect(ACCESS_LABEL.read).toBe('Read only');
  expect(maskedKey('bkr_7Hq2')).toBe('bkr_7Hq2••••');
});
