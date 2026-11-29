import { describe, expect, it } from 'vitest';
import { errorMessage, readJson } from '@/lib/api-error';

const res = (body: string, status = 500): Response => new Response(body, { status });

describe('errorMessage', () => {
  it('uses the server message, then error', async () => {
    expect(await errorMessage(res('{"message":"Nope"}', 409), 'Failed')).toBe('Nope');
    expect(await errorMessage(res('{"error":"bad_thing"}', 400), 'Failed')).toBe('bad_thing');
  });

  it('falls back to the status for a non-JSON body (an HTML error page)', async () => {
    expect(await errorMessage(res('<html>Bad gateway</html>', 502), 'Could not save')).toBe(
      'Could not save (HTTP 502)',
    );
    expect(await errorMessage(res('', 500), 'Could not save')).toBe('Could not save (HTTP 500)');
  });

  it('never returns a non-text message', async () => {
    expect(await errorMessage(res('{"message":{"code":1}}', 400), 'Failed')).toBe(
      'Failed (HTTP 400)',
    );
    expect(await errorMessage(res('{"message":"  "}', 400), 'Failed')).toBe('Failed (HTTP 400)');
    expect(await errorMessage(res('"just a string"', 400), 'Failed')).toBe('Failed (HTTP 400)');
  });
});

describe('readJson', () => {
  it('returns the object, or null for anything else', async () => {
    expect(await readJson(res('{"a":1}', 200))).toEqual({ a: 1 });
    expect(await readJson(res('nope', 200))).toBeNull();
    expect(await readJson(res('42', 200))).toBeNull();
  });
});
