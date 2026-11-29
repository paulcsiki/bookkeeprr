import * as meta from '@/features/activity/activityMeta';
import { tokens } from '@/theme/tokens';

it('does not export hand-rolled numeric content-type hues', () => {
  expect('CONTENT_TYPE_HUE' in meta).toBe(false);
  for (const v of Object.values(meta)) expect(typeof v).not.toBe('object');
});

it('derives the cover hue from the theme content-type token', () => {
  const t = tokens.tsundoku.dark;
  const d = {
    id: 1,
    qbtHash: 'a',
    status: 'imported' as const,
    addedAt: '2026-05-26T08:00:00Z',
    completedAt: null,
    importedAt: null,
    error: null,
    release: null,
    series: { id: 1, title: 'X', contentType: 'manga' as const },
  };
  const hue = meta.downloadCoverHue(d, t);
  // manga token is a red-pink (rgb 253,113,124): hue just under 360.
  expect(hue).toBeGreaterThan(340);
  expect(hue).toBeLessThan(360);
});
