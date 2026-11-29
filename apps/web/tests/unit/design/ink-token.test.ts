import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { colors } from '@bookkeeprr/tokens';

const ROOT = join(__dirname, '../../../../..');
const tokensCss = readFileSync(join(ROOT, 'packages/tokens/tokens.css'), 'utf8');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === 'node_modules' ? [] : sources(p);
    return /\.(tsx?|css)$/.test(name) ? [p] : [];
  });
}

describe('dark ink on solid status and content-type fills', () => {
  it('is one token, --color-status-foreground, with a JS twin', () => {
    const css = /--color-status-foreground:\s*([^;]+);/.exec(tokensCss)?.[1]?.trim();
    expect(css).toBeTruthy();
    expect(colors.statusForeground).toBe(css);
    expect(tokensCss).not.toMatch(/--color-on-type\s*:/);
  });

  it('no web code uses the old on-type token or the sunken surface as ink', () => {
    const offenders: string[] = [];
    for (const dir of ['apps/web/src', 'packages/ui/src']) {
      for (const file of sources(join(ROOT, dir))) {
        const src = readFileSync(file, 'utf8');
        if (/color-on-type/.test(src) || /text-\[var\(--color-sunken\)\]/.test(src)) {
          offenders.push(relative(ROOT, file));
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
