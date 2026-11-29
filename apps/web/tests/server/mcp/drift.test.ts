import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MCP_EXCLUDED, SAFE_NON_GET_ROUTES, type McpExclusion } from '@/server/mcp/exclusions';
import type { HttpMethod } from '@/server/mcp/route-ref';
import { ALL_TOOLS } from '@/server/mcp/tools';
import { listRouteOps } from '../openapi/route-inventory';

const API_DIR = join(__dirname, '../../../src/app/api');

const key = (m: string, p: string): string => `${m.toUpperCase()} ${p}`;

function pathMatches(globPath: string, path: string): boolean {
  if (!globPath.endsWith('/**')) return globPath === path;
  const base = globPath.slice(0, -3);
  return path === base || path.startsWith(`${base}/`);
}

function excludes(e: McpExclusion, method: string, path: string): boolean {
  return (
    pathMatches(e.path, path) &&
    (!e.methods || e.methods.includes(method.toUpperCase() as HttpMethod))
  );
}

const ops = listRouteOps(API_DIR);
const opKeys = new Set(ops.map((o) => key(o.method, o.path)));
const refs = ALL_TOOLS.flatMap((t) => t.routes);
const usedKeys = new Set(refs.map((r) => key(r.method, r.path)));
const isExcluded = (method: string, path: string): boolean =>
  MCP_EXCLUDED.some((e) => excludes(e, method, path));

describe('MCP drift guard', () => {
  it('every API route is covered by a tool or excluded', () => {
    const orphans = ops
      .filter((o) => !usedKeys.has(key(o.method, o.path)) && !isExcluded(o.method, o.path))
      .map((o) => key(o.method, o.path))
      .sort();
    expect(orphans, `routes with no MCP tool and no exclusion:\n${orphans.join('\n')}`).toEqual([]);
  });

  it('every exclusion (and each listed method) matches a real route', () => {
    const stale = MCP_EXCLUDED.flatMap((e) => {
      const methods = e.methods ?? [undefined];
      return methods
        .filter(
          (m) =>
            !ops.some((o) => excludes({ ...e, methods: m ? [m] : undefined }, o.method, o.path)),
        )
        .map((m) => `${m ?? '*'} ${e.path}`);
    });
    expect(stale).toEqual([]);
  });

  it('no route is both excluded and used by a tool', () => {
    const both = ops
      .filter((o) => usedKeys.has(key(o.method, o.path)) && isExcluded(o.method, o.path))
      .map((o) => key(o.method, o.path));
    expect(both).toEqual([]);
  });

  it('every tool route exists in the route inventory with that method', () => {
    const missing = [...usedKeys].filter((k) => !opKeys.has(k));
    expect(missing).toEqual([]);
  });

  it('tools with no routes are explicitly allowlisted (they count as read-safe)', () => {
    // A tool with routes: [] passes the "all routes safe" check vacuously, so it
    // would be offered to read-only grants. Only allowlisted tools may do that.
    const ROUTELESS_TOOLS = ['whoami'];
    const routeless = ALL_TOOLS.filter((t) => t.routes.length === 0)
      .map((t) => t.name)
      .sort();
    expect(routeless).toEqual([...ROUTELESS_TOOLS].sort());
  });

  it('every exclusion has a reason', () => {
    expect(MCP_EXCLUDED.filter((e) => e.reason.trim() === '').map((e) => e.path)).toEqual([]);
  });

  it('tool names are unique, well-formed, and the count is bounded', () => {
    const names = ALL_TOOLS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter((n) => !/^[a-z][a-z0-9_]{2,63}$/.test(n))).toEqual([]);
    expect(ALL_TOOLS.length).toBeGreaterThanOrEqual(40);
    expect(ALL_TOOLS.length).toBeLessThanOrEqual(90);
  });

  it('safe non-GET routes are explicitly allowlisted, and the allowlist has no stale entries', () => {
    const safeNonGet = new Set(
      refs.filter((r) => r.method !== 'GET' && r.safe).map((r) => key(r.method, r.path)),
    );
    const allowed = new Set(SAFE_NON_GET_ROUTES.map((r) => key(r.method, r.path)));
    expect([...safeNonGet].filter((k) => !allowed.has(k))).toEqual([]);
    expect([...allowed].filter((k) => !safeNonGet.has(k))).toEqual([]);
    expect(SAFE_NON_GET_ROUTES.filter((r) => r.reason.trim() === '')).toEqual([]);
  });

  it('stored-secret test routes are reachable only through test_settings', () => {
    const guarded = [
      '/api/qbt/test-connection',
      '/api/torrent-client/test',
      '/api/indexers/prowlarr/test',
      '/api/indexers/torznab/caps',
    ];
    const offenders = ALL_TOOLS.filter((t) => t.name !== 'test_settings').flatMap((t) =>
      t.routes.filter((r) => guarded.includes(r.path)).map((r) => `${t.name}: ${r.path}`),
    );
    expect(offenders).toEqual([]);
    for (const p of guarded) {
      expect(refs.some((r) => r.path === p)).toBe(true);
    }
  });
});
