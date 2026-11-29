import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sheetListStyle } from '@/components/kit/Sheet';

describe('sheetListStyle', () => {
  it('caps at the window fraction but shrinks to the room left by a pinned footer', () => {
    const s = sheetListStyle(393, 0.6);
    expect(s.maxHeight).toBe(236);
    // flexShrink 1 is what lets a short landscape panel give the list only what
    // is left above the footer instead of letting the footer cover the last rows.
    expect(s.flexShrink).toBe(1);
    expect(s.flexGrow).toBe(0);
    expect(s.minHeight).toBeGreaterThan(0);
  });
});

describe('selfScrolling sheets with a pinned footer', () => {
  const root = join(__dirname, '../../../../src/features/library');
  it.each(['LibraryFilterSheet.tsx', 'groups/MoveToGroupSheet.tsx'])(
    '%s sizes its list with sheetListStyle, not a bare maxHeight',
    (file) => {
      const src = readFileSync(join(root, file), 'utf8');
      expect(src).toContain('sheetListStyle(');
      expect(src).not.toMatch(/maxHeight:\s*height\s*\*/);
    },
  );
});
