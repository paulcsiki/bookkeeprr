import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

/**
 * Tablet pages end their scroll through `useBottomClearance` so the audiobook
 * mini player (which floats over the page) never covers the last rows. A
 * hardcoded numeric `paddingBottom` in a page's `contentContainerStyle` is the
 * regression this guards: every tablet page that slipped through in earlier
 * reviews did it. Sheets and other modal bodies keep their own padding.
 */
const SRC = join(__dirname, '../../../../src');

/** Feature files that are whole pages (screens live under src/screens). */
const FEATURE_PAGES = [
  'features/activity/TabletActivity.tsx',
  'features/dashboard/tablet/TabletHomeLayout.tsx',
  'features/library/tablet/LibraryTablet.tsx',
  'features/search/TabletSearchScreen.tsx',
  'features/series/SeriesDetailScreen.tsx',
  'features/settings/SettingsHomeContent.tsx',
];

/** Files under src/screens whose scroll views are sheet bodies, not pages. */
const SHEET_BODIES: Record<string, string> = {
  'screens/settings/Updates.tsx': 'ReleaseNotesSheet body',
  'screens/discover/SuwayomiMatch.tsx': 'the add sheet body',
};

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx$/.test(name)) out.push(p);
  }
  return out;
}

/** The text of the balanced `{...}` / `[...]` / `(...)` that opens at `from`. */
function balanced(code: string, from: number): string {
  const open = code[from]!;
  const close = open === '{' ? '}' : open === '[' ? ']' : ')';
  let depth = 0;
  for (let i = from; i < code.length; i += 1) {
    if (code[i] === open) depth += 1;
    else if (code[i] === close) {
      depth -= 1;
      if (depth === 0) return code.slice(from, i + 1);
    }
  }
  return code.slice(from);
}

const NUMERIC_BOTTOM = /paddingBottom:\s*\d/;

/** `name: { ... }` entries of every `StyleSheet.create({...})` in the file. */
function styleSheetEntries(code: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of code.matchAll(/StyleSheet\.create\(/g)) {
    const obj = balanced(code, code.indexOf('{', m.index));
    for (const e of obj.matchAll(/(\w+):\s*\{/g)) {
      const body = balanced(obj, obj.indexOf('{', e.index! + e[1]!.length));
      out.set(e[1]!, body);
    }
  }
  return out;
}

/**
 * Hardcoded numeric `paddingBottom` in a page's scroll content: inline objects,
 * arrays of styles, `StyleSheet` entries (`styles.content`) and a local
 * `const content = {...}` passed to `contentContainerStyle`.
 */
export function hardcodedBottoms(code: string): { index: number; text: string }[] {
  const found: { index: number; text: string }[] = [];
  const sheet = styleSheetEntries(code);
  for (const m of code.matchAll(/contentContainerStyle=\{/g)) {
    const start = m.index! + m[0].length - 1;
    const expr = balanced(code, start);
    if (NUMERIC_BOTTOM.test(expr)) {
      found.push({ index: m.index!, text: expr });
      continue;
    }
    for (const ref of expr.matchAll(/\b([A-Za-z_]\w*)\.(\w+)\b/g)) {
      const body = sheet.get(ref[2]!);
      if (body && NUMERIC_BOTTOM.test(body))
        found.push({ index: m.index!, text: `${ref[0]}: ${body}` });
    }
    const ident = /^\{\s*([A-Za-z_]\w*)\s*\}$/.exec(expr)?.[1];
    if (ident) {
      const def = new RegExp(`const ${ident}\\s*(?::[^=]+)?=\\s*([\\[{])`).exec(code);
      if (def) {
        const literal = balanced(code, def.index + def[0].length - 1);
        if (NUMERIC_BOTTOM.test(literal))
          found.push({ index: m.index!, text: `${ident} = ${literal}` });
      }
    }
  }
  return found;
}

describe('tablet page bottom padding', () => {
  it('no page hardcodes a numeric paddingBottom in its scroll content', () => {
    const files = [...walk(join(SRC, 'screens')), ...FEATURE_PAGES.map((f) => join(SRC, f))];
    const offenders: string[] = [];
    for (const file of files) {
      const rel = file.slice(SRC.length + 1);
      if (SHEET_BODIES[rel]) continue;
      const code = readFileSync(file, 'utf8');
      for (const m of hardcodedBottoms(code)) {
        const line = code.slice(0, m.index).split('\n').length;
        offenders.push(`${rel}:${line}: ${m.text.replace(/\s+/g, ' ').slice(0, 90)}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('the Home column does not hardcode its bottom either', () => {
    const code = readFileSync(join(SRC, 'features/dashboard/tablet/TabletHomeLayout.tsx'), 'utf8');
    expect(code).not.toMatch(/paddingBottom:\s*\d+/);
  });

  describe('the guard itself', () => {
    it('catches an inline object, a style array, a StyleSheet entry and a local const', () => {
      expect(hardcodedBottoms('<S contentContainerStyle={{ paddingBottom: 24 }} />')).toHaveLength(
        1,
      );
      expect(
        hardcodedBottoms('<S contentContainerStyle={[{ gap: 4 }, { paddingBottom: 32 }]} />'),
      ).toHaveLength(1);
      expect(
        hardcodedBottoms(
          'const styles = StyleSheet.create({ content: { padding: 8, paddingBottom: 40 } });\n<S contentContainerStyle={styles.content} />',
        ),
      ).toHaveLength(1);
      expect(
        hardcodedBottoms(
          'const styles = StyleSheet.create({ content: { padding: 8, paddingBottom: 40 } });\n<S contentContainerStyle={[styles.base, styles.content]} />',
        ),
      ).toHaveLength(1);
      expect(
        hardcodedBottoms('const body = { paddingBottom: 20 };\n<S contentContainerStyle={body} />'),
      ).toHaveLength(1);
    });

    it('lets a clearance value through', () => {
      expect(
        hardcodedBottoms('<S contentContainerStyle={{ paddingBottom: bottomClearance }} />'),
      ).toEqual([]);
      expect(
        hardcodedBottoms(
          'const styles = StyleSheet.create({ content: { padding: 8 } });\n<S contentContainerStyle={[styles.content, { paddingBottom: bottom }]} />',
        ),
      ).toEqual([]);
      expect(
        hardcodedBottoms('<S style={{ paddingBottom: 12 }} contentContainerStyle={{ gap: 2 }} />'),
      ).toEqual([]);
    });
  });
});
