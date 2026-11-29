import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { adminCookie } from '../../helpers/auth';
import { expectShape } from '../../helpers/assert-spec';
import { MessageResponse } from '@/server/openapi/schemas/common';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { GET as absGet } from '@/app/api/settings/library-sync/audiobookshelf/route';
import { GET as absLibrariesGet } from '@/app/api/settings/library-sync/audiobookshelf/libraries/route';
import { GET as calibreGet } from '@/app/api/settings/library-sync/calibre/route';
import { GET as suwayomiGet } from '@/app/api/settings/suwayomi/route';
import { GET as linksGet } from '@/app/api/suwayomi/links/route';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb();
});
afterEach(() => h.cleanup());

async function memberCookie(): Promise<string> {
  const u = await insertUser({
    username: 'member',
    passwordHash: 'x',
    role: 'user',
    mustChangePassword: false,
  });
  const s = await createSession({ userId: u.id, userAgent: null, ipAddress: null });
  return `bookkeeprr_session=${s.token}`;
}

const req = (path: string, cookie?: string): Request =>
  new Request(`http://localhost${path}`, { headers: cookie ? { cookie } : {} });

const ROUTES: [string, (r: Request) => Promise<Response>][] = [
  ['/api/settings/library-sync/audiobookshelf', absGet],
  ['/api/settings/library-sync/audiobookshelf/libraries', absLibrariesGet],
  ['/api/settings/library-sync/calibre', calibreGet],
  ['/api/settings/suwayomi', suwayomiGet],
  ['/api/suwayomi/links', linksGet],
];

describe('integration settings reads are admin-only', () => {
  for (const [path, get] of ROUTES) {
    it(`GET ${path}: 403 for a member, 401 without credentials, allowed for an admin`, async () => {
      const member = await get(req(path, await memberCookie()));
      expect(member.status).toBe(403);
      await expectShape(MessageResponse, member, `GET ${path} (403)`);

      const anon = await get(req(path));
      expect(anon.status).toBe(401);
      await expectShape(MessageResponse, anon, `GET ${path} (401)`);

      const admin = await get(req(path, await adminCookie()));
      expect([200, 503]).toContain(admin.status);
    });
  }
});
