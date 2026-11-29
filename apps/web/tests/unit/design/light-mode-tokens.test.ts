import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(__dirname, '../../../src/app/globals.css'), 'utf8');
const tokens = readFileSync(join(__dirname, '../../../../../packages/tokens/tokens.css'), 'utf8');

function block(selector: RegExp): string {
  const m = selector.exec(css);
  expect(m, `no block for ${selector}`).not.toBeNull();
  const start = m!.index + m![0].length;
  return css.slice(start, css.indexOf('}', start));
}

function value(src: string, token: string): string | null {
  return new RegExp(`${token}:\\s*([^;]+);`).exec(src)?.[1]?.trim() ?? null;
}

/** Lightness (%) of an `hsl(h s% l%)` value. */
function lightness(v: string | null): number {
  const m = /hsl\(\s*[\d.]+\s+[\d.]+%\s+([\d.]+)%\s*\)/.exec(v ?? '');
  expect(m, `not an hsl value: ${v}`).not.toBeNull();
  return Number(m![1]);
}

const ELEVATION = ['--color-sunken', '--color-elevated', '--color-elevated-2', '--color-hover'];

describe('light mode elevation tokens', () => {
  const light = block(/\[data-mode='light'\]\s*\{/);
  const stage = block(/\.login-stage,\s*\.dark-stage\s*\{/);

  it.each(ELEVATION)('%s has a light value in light mode', (token) => {
    // Light surfaces: well above mid-grey so dark foreground text stays legible.
    expect(lightness(value(light, token))).toBeGreaterThanOrEqual(88);
  });

  it.each(ELEVATION)('%s stays dark on the always-dark sign-in stages', (token) => {
    expect(value(stage, token)).toBe(value(tokens, token));
    expect(lightness(value(stage, token))).toBeLessThan(20);
  });
});
