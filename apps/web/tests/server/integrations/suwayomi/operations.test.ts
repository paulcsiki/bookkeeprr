import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as ops from '@/server/integrations/suwayomi/operations';

const FIXTURES = join(process.cwd(), 'tests/fixtures/suwayomi');

const OPERATION_NAMES = [
  'Q_ABOUT_SERVER',
  'Q_SOURCES',
  'M_FETCH_SOURCE_MANGA',
  'M_FETCH_MANGA_DETAIL',
  'M_FETCH_CHAPTERS',
  'M_ENQUEUE_CHAPTER',
  'M_DEQUEUE_CHAPTER',
  'Q_DOWNLOAD_QUEUE',
  'Q_CHAPTERS_BY_IDS',
  'M_FETCH_CHAPTER_PAGES',
  'M_LOGIN',
  'M_REFRESH_TOKEN',
  'Q_SERVER_SETTINGS',
] as const;

function bracesBalanced(src: string): boolean {
  const pairs: Record<string, string> = { '}': '{', ')': '(', ']': '[' };
  const stack: string[] = [];
  for (const ch of src) {
    if (ch === '{' || ch === '(' || ch === '[') stack.push(ch);
    else if (ch in pairs) {
      if (stack.pop() !== pairs[ch]) return false;
    }
  }
  return stack.length === 0;
}

describe('suwayomi operations', () => {
  it('pins the version and payload mode', () => {
    expect(ops.SUWAYOMI_MIN_VERSION).toMatch(/^v\d+\.\d+\.\d+$/);
    expect(['pages', 'cbz']).toContain(ops.PAGE_FETCH_MODE);
  });

  it.each(OPERATION_NAMES)('%s is a well-formed GraphQL operation', (name) => {
    const src = (ops as Record<string, unknown>)[name];
    expect(typeof src).toBe('string');
    const text = (src as string).trim();
    expect(text.length).toBeGreaterThan(0);
    const keyword = name.startsWith('Q_') ? 'query' : 'mutation';
    expect(text).toMatch(new RegExp(`^${keyword}\\s+[A-Za-z]+[\\s({]`));
    expect(bracesBalanced(text)).toBe(true);
    // No unresolved template interpolation leaked into the string.
    expect(text).not.toContain('${');
  });

  it.each(OPERATION_NAMES)('%s has a fixture', (name) => {
    const raw = readFileSync(join(FIXTURES, `${name}.json`), 'utf-8');
    expect(JSON.parse(raw)).toHaveProperty('data');
  });

  it('every fixture is valid JSON with data (or errors for *.error.json)', () => {
    const files = readdirSync(FIXTURES).filter((f) => f.endsWith('.json'));
    expect(files.length).toBeGreaterThanOrEqual(OPERATION_NAMES.length);
    for (const f of files) {
      const body = JSON.parse(readFileSync(join(FIXTURES, f), 'utf-8')) as Record<string, unknown>;
      if (f.endsWith('.error.json')) {
        expect(Array.isArray(body.errors), f).toBe(true);
      } else {
        expect(body, f).toHaveProperty('data');
      }
    }
  });
});
