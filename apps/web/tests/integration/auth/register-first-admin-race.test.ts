/**
 * Two parallel first-admin registrations (web or mobile) must create exactly
 * one admin: the zero-users check and the insert run under one write lock.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { countUsers } from '@/server/db/users';
import { POST as webRegister } from '@/app/api/auth/register-first-admin/route';
import { POST as mobileRegister } from '@/app/api/mobile/auth/register-first-admin/route';

let h: SeedHandle;

beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
  process.env.BOOKKEEPRR_SESSION_SECRET = 'test-session-secret-at-least-32-chars-long';
});

afterEach(() => {
  h.cleanup();
  delete process.env.BOOKKEEPRR_SESSION_SECRET;
});

function req(path: string, email: string): Request {
  return new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'hunter22-correct' }),
  });
}

describe('register-first-admin concurrency', () => {
  it('web: two parallel registrations -> exactly one 201', async () => {
    const results = await Promise.all([
      webRegister(req('/api/auth/register-first-admin', 'a@example.com')),
      webRegister(req('/api/auth/register-first-admin', 'b@example.com')),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await countUsers()).toBe(1);
  });

  it('mobile: two parallel registrations -> exactly one 201', async () => {
    const results = await Promise.all([
      mobileRegister(req('/api/mobile/auth/register-first-admin', 'a@example.com')),
      mobileRegister(req('/api/mobile/auth/register-first-admin', 'b@example.com')),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await countUsers()).toBe(1);
  });

  it('web and mobile racing each other -> exactly one admin', async () => {
    const results = await Promise.all([
      webRegister(req('/api/auth/register-first-admin', 'a@example.com')),
      mobileRegister(req('/api/mobile/auth/register-first-admin', 'b@example.com')),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await countUsers()).toBe(1);
  });
});
