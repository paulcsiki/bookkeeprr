import { describe, expect, it } from 'vitest';
import { safeNext } from '@/lib/safe-next';

describe('safeNext', () => {
  it.each(['//evil.com', 'https://evil.com', 'javascript:alert(1)', '/\\evil.com', 'evil', ''])(
    'rejects %s',
    (v) => expect(safeNext(v)).toBe('/'),
  );
  it('defaults null/undefined to /', () => {
    expect(safeNext(null)).toBe('/');
    expect(safeNext(undefined)).toBe('/');
  });
  it('allows same-origin paths with a query', () => {
    expect(safeNext('/oauth/authorize?client_id=x&state=y')).toBe(
      '/oauth/authorize?client_id=x&state=y',
    );
    expect(safeNext('/library')).toBe('/library');
  });
});
