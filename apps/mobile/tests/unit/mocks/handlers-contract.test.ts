/**
 * Guard: every route the MSW mocks use must exist on the server, with the
 * mocked HTTP method.
 *
 * A drifted mock once hid a real bug: the old Add series screen searched
 * `GET /api/mobile/search`, a route the server never had, and its tests passed
 * against the mock. This walks `tests/mocks/handlers.ts` and every test file
 * (most hook tests register their own handlers with `server.use(...)`), turns
 * each mocked path into segments, and checks that `apps/web/src/app/api` has a
 * matching `route.ts` that exports the method.
 *
 * Matching: a literal segment matches its own folder. It falls back to a
 * `[param]` folder only when it looks like a value (it contains a digit or a
 * dot, e.g. `/api/series/5`, a hash or a file name), so a word like `search`
 * can never slip through an `[id]` folder. `:param` and `${...}` segments are
 * wildcards in the mock, so they match any folder; `*` matches any subtree.
 */
import fs from 'fs';
import path from 'path';

const TESTS_ROOT = path.resolve(__dirname, '../..');
const API_ROOT = path.resolve(__dirname, '../../../../web/src/app/api');

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'ALL';
type Mock = { method: Method; path: string; file: string };

function testFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== 'node_modules' && e.name !== 'e2e') out.push(...testFiles(p));
    } else if (/\.test\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}

function mocksIn(file: string): Mock[] {
  const src = fs.readFileSync(file, 'utf8');
  const re = /http\.(get|post|put|patch|delete|all)\(\s*[`'"]([^`'"]+)[`'"]/g;
  const out: Mock[] = [];
  for (const m of src.matchAll(re)) {
    const raw = m[2]!;
    const i = raw.indexOf('/api/');
    if (i < 0) continue;
    out.push({
      method: m[1]!.toUpperCase() as Method,
      path: raw.slice(i + '/api/'.length).split('?')[0]!,
      file: path.relative(TESTS_ROOT, file),
    });
  }
  return out;
}

function allMocks(): Mock[] {
  const files = [path.join(TESTS_ROOT, 'mocks/handlers.ts'), ...testFiles(TESTS_ROOT)];
  const seen = new Map<string, Mock>();
  for (const f of files) {
    for (const m of mocksIn(f)) {
      const key = `${m.method} ${m.path}`;
      if (!seen.has(key)) seen.set(key, m);
    }
  }
  return [...seen.values()].sort((a, b) =>
    `${a.path} ${a.method}`.localeCompare(`${b.path} ${b.method}`),
  );
}

function exportsMethod(dir: string, method: Method): boolean {
  const file = ['route.ts', 'route.tsx'].map((f) => path.join(dir, f)).find(fs.existsSync);
  if (!file) return false;
  if (method === 'ALL') return true;
  const src = fs.readFileSync(file, 'utf8');
  return new RegExp(
    `export\\s+(?:async\\s+)?function\\s+${method}\\b|export\\s+const\\s+${method}\\b|export\\s*\\{[^}]*\\b${method}\\b[^}]*\\}`,
  ).test(src);
}

const isParamDir = (name: string) => /^\[[^.\]]+\]$/.test(name);
const isCatchAllDir = (name: string) => /^\[\[?\.\.\.[^\]]+\]\]?$/.test(name);
const isDynamicSegment = (s: string) => s.startsWith(':') || /^\$\{[^}]*\}$/.test(s);
const looksLikeValue = (s: string) => /[\d.]/.test(s) || s.includes('${');

/**
 * Mocks that deliberately hit a route the server doesn't have, with the reason.
 * Keep this list short: every entry is a place a drifted mock could hide.
 */
const ALLOWED_FAKE = new Set([
  // The API client's 401 handling is exercised with a made-up path; no screen calls it.
  'GET expired',
]);

function anyRouteBelow(dir: string, method: Method): boolean {
  if (exportsMethod(dir, method)) return true;
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .some((e) => e.isDirectory() && anyRouteBelow(path.join(dir, e.name), method));
}

function routeFor(segments: string[], method: Method, dir = API_ROOT): boolean {
  if (segments.length === 0) return exportsMethod(dir, method);
  const [head, ...rest] = segments;
  if (head === '*') return anyRouteBelow(dir, method);
  const dirs = fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name);
  if (!isDynamicSegment(head!)) {
    if (dirs.includes(head!) && routeFor(rest, method, path.join(dir, head!))) return true;
    if (!looksLikeValue(head!)) return false;
  }
  for (const d of dirs) {
    const wildcard = isDynamicSegment(head!) && !isCatchAllDir(d);
    if ((wildcard || isParamDir(d)) && routeFor(rest, method, path.join(dir, d))) return true;
    if (isCatchAllDir(d) && exportsMethod(path.join(dir, d), method)) return true;
  }
  return false;
}

describe('MSW handlers match real server routes', () => {
  const mocks = allMocks();

  it('finds the mocked routes', () => {
    expect(mocks.length).toBeGreaterThan(20);
  });

  it.each(mocks.map((m) => [m.method, m.path, m.file]))(
    '%s /api/%s (%s) exists under apps/web/src/app/api',
    (method, p) => {
      if (ALLOWED_FAKE.has(`${method} ${p}`)) return;
      expect(routeFor(p.split('/').filter(Boolean), method as Method)).toBe(true);
    },
  );

  // The guard must reject what it is for.
  it('rejects a word that only matches a [param] folder, and a wrong method', () => {
    expect(routeFor(['mobile', 'search'], 'GET')).toBe(false);
    expect(routeFor(['series', '5'], 'GET')).toBe(true);
    expect(routeFor(['downloads', 'counts'], 'DELETE')).toBe(false);
  });
});
