import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

/**
 * On iOS the phone shell's tab bar floats over the bottom of every screen in the
 * tab stacks. A hand-rolled bar pinned to a full screen's bottom edge (a top
 * border, padded past `insets.bottom`) ends up underneath it and taps land on a
 * tab: the Collection wizard's Next button was unreachable for exactly this
 * reason. Such a footer must be the kit `PinnedFooter` (hides the shell tab bar
 * while mounted). Settings forms use `Screen`'s `floating` bar and long lists use
 * `useBottomClearance`; sheets are their own Modal and cover the bar.
 */
const SRC = join(__dirname, '../../../../src');
const SKIP_DIRS = ['components/', 'screens/onboarding/', 'screens/reader/', 'features/reader/'];
/** Files whose bordered footer lives inside a native Modal (its own window, above the tab bar). */
const MODAL_FOOTERS = ['features/updates/ChangelogModal.tsx'];
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx$/.test(name)) out.push(p);
  }
  return out;
}

/** A `paddingBottom` built from the safe-area bottom inset within a bordered-top view. */
function handRolledFooter(code: string): boolean {
  const lines = code.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    if (!/paddingBottom:[^\n]*insets\.bottom/.test(lines[i]!)) continue;
    const near = lines.slice(Math.max(0, i - 8), i + 9).join('\n');
    if (/borderTopWidth:\s*1/.test(near)) return true;
  }
  return false;
}

describe('pinned footers in the phone tab shell', () => {
  const files = walk(SRC)
    .map((f) => ({ f, rel: f.slice(SRC.length + 1) }))
    .filter(({ rel }) => !SKIP_DIRS.some((d) => rel.startsWith(d)) && !MODAL_FOOTERS.includes(rel));

  it('no screen hand-rolls a bottom-pinned footer instead of using PinnedFooter', () => {
    const offenders = files
      .filter(({ f }) => handRolledFooter(readFileSync(f, 'utf8')))
      .map(({ rel }) => rel);
    expect(offenders).toEqual([]);
  });

  it('PinnedFooter steps the shell tab bar aside on iOS phones', () => {
    const code = readFileSync(join(SRC, 'components/kit/PinnedFooter.tsx'), 'utf8');
    expect(code).toContain('useHideShellTabBar(');
    expect(code).toContain("!== 'android'");
    expect(code).toContain('!twoPane');
  });
});
