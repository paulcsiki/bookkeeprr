import { createHash } from 'node:crypto';
import { sha256Base64 } from '@/features/reader/lib/sha256';

it('matches node crypto for ASCII, UTF-8 and block-boundary inputs', () => {
  const inputs = [
    '',
    'abc',
    'é漢字🙂',
    'x'.repeat(55),
    'x'.repeat(56),
    'y'.repeat(64),
    'z'.repeat(1000),
  ];
  for (const s of inputs) {
    expect(sha256Base64(s)).toBe(createHash('sha256').update(s, 'utf8').digest('base64'));
  }
});
