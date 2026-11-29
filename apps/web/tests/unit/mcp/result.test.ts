import { describe, expect, it } from 'vitest';
import { MAX_TOOL_TEXT, toToolResult } from '@/server/mcp/result';

function textOf(r: ReturnType<typeof toToolResult>): string {
  const first = r.content[0];
  if (first?.type !== 'text') throw new Error('expected text content');
  return first.text;
}

describe('toToolResult', () => {
  it('maps a 2xx object to structuredContent plus a JSON text rendering', () => {
    const r = toToolResult({ status: 200, json: { id: 1, name: 'x' }, text: null });
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent).toEqual({ id: 1, name: 'x' });
    expect(textOf(r)).toBe('{"id":1,"name":"x"}');
  });

  it('wraps a 2xx array as { items }', () => {
    const r = toToolResult({ status: 200, json: [1, 2], text: null });
    expect(r.structuredContent).toEqual({ items: [1, 2] });
    expect(textOf(r)).toBe('[1,2]');
  });

  it('renders a 2xx text or empty body without structuredContent', () => {
    const t = toToolResult({ status: 200, json: null, text: 'hello' });
    expect(t.structuredContent).toBeUndefined();
    expect(textOf(t)).toBe('hello');
    const e = toToolResult({ status: 204, json: null, text: null });
    expect(e.isError).toBeFalsy();
    expect(textOf(e)).toBe('OK (204)');
  });

  it('maps 401/403 to a permission error with the route message', () => {
    const r = toToolResult({
      status: 403,
      json: { message: 'This agent has read-only access' },
      text: null,
    });
    expect(r.isError).toBe(true);
    expect(textOf(r)).toBe('Permission denied: This agent has read-only access');
    const u = toToolResult({ status: 401, json: null, text: null });
    expect(u.isError).toBe(true);
    expect(textOf(u)).toMatch(/^Permission denied/);
  });

  it('maps 404 to Not found using error or message', () => {
    const r = toToolResult({ status: 404, json: { error: 'not found' }, text: null });
    expect(r.isError).toBe(true);
    expect(textOf(r)).toBe('Not found: not found');
  });

  it('maps other 4xx to Request rejected with message and issues', () => {
    const r = toToolResult({
      status: 400,
      json: {
        message: 'Invalid request body',
        issues: [{ path: ['name'], message: 'Required' }],
      },
      text: null,
    });
    expect(r.isError).toBe(true);
    expect(textOf(r)).toBe('Request rejected (400): Invalid request body (name: Required)');
    const c = toToolResult({ status: 409, json: null, text: 'conflict!' });
    expect(textOf(c)).toBe('Request rejected (409): conflict!');
  });

  it('maps 5xx to a server error without leaking the body', () => {
    const r = toToolResult({ status: 502, json: { error: 'stack trace...' }, text: null });
    expect(r.isError).toBe(true);
    expect(textOf(r)).toBe('Server error (502)');
  });

  it('truncates oversized results and drops structuredContent', () => {
    const r = toToolResult({ status: 200, json: { blob: 'a'.repeat(250_000) }, text: null });
    const t = textOf(r);
    expect(r.structuredContent).toBeUndefined();
    expect(
      t.endsWith('\n[truncated: result too large, narrow the query or use limit/offset]'),
    ).toBe(true);
    expect(t.length).toBeLessThanOrEqual(
      MAX_TOOL_TEXT +
        '\n[truncated: result too large, narrow the query or use limit/offset]'.length,
    );
    expect(t.length).toBeGreaterThan(MAX_TOOL_TEXT);
  });
});
