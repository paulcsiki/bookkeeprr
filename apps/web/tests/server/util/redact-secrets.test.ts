import { describe, expect, it } from 'vitest';
import { redactSecrets } from '@/server/util/redact-secrets';

describe('redactSecrets', () => {
  it('stays linear on hostile input (200 KB in under 50 ms)', () => {
    for (const input of [
      'a'.repeat(200_000),
      'a.'.repeat(100_000),
      'a-'.repeat(100_000),
      `http://${'a.'.repeat(100_000)}`,
      'a:'.repeat(100_000),
      `http://${'a'.repeat(200_000)}`,
      `${'ab://'.repeat(40_000)}`,
      `x?${'key='.repeat(50_000)}`,
      `http://${'@a'.repeat(100_000)}`,
      ' x-api-key:'.repeat(20_000),
      ` ${'a'.repeat(31)}`.repeat(6_000),
      `{"password":"${'\\\\'.repeat(100_000)}`,
      '"token":"'.repeat(20_000),
      'Authorization: '.repeat(14_000),
      ' sid='.repeat(50_000),
      `{"id_token":"${'x'.repeat(200_000)}`,
    ]) {
      const t0 = performance.now();
      redactSecrets(input);
      expect(performance.now() - t0).toBeLessThan(50);
    }
  });

  it('still strips userinfo and query secrets', () => {
    expect(redactSecrets('GET http://admin:hunter2@qbt:8080/api?apikey=abc&q=1')).toBe(
      'GET http://qbt:8080/api?apikey=[redacted]&q=1',
    );
  });

  it('takes userinfo up to the last @ before the host (raw @ or / in the password)', () => {
    expect(redactSecrets('fetch failed for http://admin:p@ss@qbt:8080/x')).toBe(
      'fetch failed for http://qbt:8080/x',
    );
    expect(redactSecrets('fetch failed for http://admin:pa/ss@rt:8000/RPC2')).toBe(
      'fetch failed for http://rt:8000/RPC2',
    );
    expect(redactSecrets('http://u:a@b@c@host/ ok')).toBe('http://host/ ok');
  });

  it('redacts *api*key, x-api-key and mam_id params, and an X-Api-Key header', () => {
    for (const [input, secret] of [
      ['GET /api?x_api_key=S1&q=1', 'S1'],
      ['GET /api?myapikey=S2', 'S2'],
      ['GET /api?x-api-key=S3', 'S3'],
      ['cookie: mam_id=S4; other=1', 'S4'],
      ['GET /x?mam_id=S5', 'S5'],
      ['request failed (X-Api-Key: S6) 401', 'S6'],
      ['x-api-key=S7', 'S7'],
    ] as const) {
      const out = redactSecrets(input);
      expect(out, input).not.toContain(secret);
      expect(out, input).toContain('[redacted]');
    }
    expect(redactSecrets('GET /x?q=monkey&page=2')).toBe('GET /x?q=monkey&page=2');
  });

  it('redacts JSON-style secrets', () => {
    for (const [input, secret] of [
      ['body {"apikey":"S1","q":"x"}', 'S1'],
      ['{"password": "S2"}', 'S2'],
      ['{ "token" : "S3" }', 'S3'],
      ['{"api_key":"S4"}', 'S4'],
      ['{"client_secret":"S5"}', 'S5'],
      ['{"X-Api-Key":"S6"}', 'S6'],
      ['{"password":"a \\"quoted\\" S7 secret"}', 'S7'],
    ] as const) {
      const out = redactSecrets(input);
      expect(out, input).not.toContain(secret);
      expect(out, input).toContain('[redacted]');
    }
    expect(redactSecrets('{"title":"Monkey","page":2}')).toBe('{"title":"Monkey","page":2}');
  });

  it('redacts Authorization: Bearer and Basic headers', () => {
    expect(redactSecrets('401 with Authorization: Bearer bkr_S1abc')).not.toContain('S1abc');
    expect(redactSecrets('authorization: Basic dXNlcjpwYXNz retry')).toBe(
      'authorization: Basic [redacted] retry',
    );
    expect(redactSecrets('{"Authorization":"Bearer S3"}')).not.toContain('S3');
  });

  it('redacts a JSON secret value longer than 1024 characters to its end', () => {
    const long = 'S'.repeat(1500);
    expect(redactSecrets(`{"token":"${long}","q":1}`)).toBe('{"token":"[redacted]","q":1}');
    expect(redactSecrets(`{"password":"${long}`)).not.toContain('SSS');
  });

  it('redacts refresh, id, auth and session tokens, passwd and the SID cookie', () => {
    for (const [input, secret] of [
      ['{"refresh_token":"S1"}', 'S1'],
      ['{"id_token":"S2"}', 'S2'],
      ['GET /x?auth_token=S3', 'S3'],
      ['{"session_token":"S4"}', 'S4'],
      ['{"sessiontoken":"S5"}', 'S5'],
      ['{"passwd":"S6"}', 'S6'],
      ['set-cookie: SID=S7; HttpOnly', 'S7'],
      ['cookie: SID=S8', 'S8'],
    ] as const) {
      const out = redactSecrets(input);
      expect(out, input).not.toContain(secret);
      expect(out, input).toContain('[redacted]');
    }
  });

  it('caps very long messages', () => {
    const out = redactSecrets(`${'x'.repeat(10_000)} http://u:p@h/`);
    expect(out.length).toBeLessThanOrEqual(2_100);
    expect(out).not.toContain('u:p@');
  });
});
