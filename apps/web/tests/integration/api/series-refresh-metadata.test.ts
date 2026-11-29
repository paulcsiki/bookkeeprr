import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { POST } from '@/app/api/series/[id]/refresh-metadata/route';
import { insertSeries } from '@/server/db/series';
import { listJobsByKind } from '@/server/db/jobs';
import { insertUser } from '@/server/db/users';
import { createSession } from '@/server/db/sessions';
import { hashPassword } from '@/server/auth/password';

let h: SeedHandle;

beforeEach(async () => {
  h = await seedDb();
});
afterEach(() => h.cleanup());

async function adminCookie(): Promise<string> {
  const admin = await insertUser({
    username: 'admin',
    passwordHash: await hashPassword('hunter22'),
    role: 'admin',
    mustChangePassword: false,
  });
  const s = await createSession({ userId: admin.id, userAgent: null, ipAddress: null });
  return `bookkeeprr_session=${s.token}`;
}

function req(id: string, cookie?: string): Request {
  return new Request(`http://test/api/series/${id}/refresh-metadata`, {
    method: 'POST',
    headers: cookie ? { cookie } : {},
  });
}

describe('POST /api/series/[id]/refresh-metadata', () => {
  it('rejects non-admins', async () => {
    const res = await POST(req(String(h.seriesId)), {
      params: Promise.resolve({ id: String(h.seriesId) }),
    });
    expect([401, 403]).toContain(res.status);
  });

  it('queues metadata_hydrate for a series without a mangadexId', async () => {
    const cookie = await adminCookie();
    const res = await POST(req(String(h.seriesId), cookie), {
      params: Promise.resolve({ id: String(h.seriesId) }),
    });
    expect(res.status).toBe(202);
    const meta = await listJobsByKind('metadata_hydrate');
    expect(
      meta.some((j) => (JSON.parse(j.payloadJson) as { seriesId: number }).seriesId === h.seriesId),
    ).toBe(true);
    // No mangadexId on the default series → no volume-hydrate enqueued.
    const vol = await listJobsByKind('mangadex_volume_hydrate');
    expect(vol).toHaveLength(0);
  });

  it('also queues mangadex_volume_hydrate when the series has a mangadexId', async () => {
    const cookie = await adminCookie();
    const mid = await insertSeries({
      anilistId: 4242,
      mangadexId: '8eda5dcd-ae4a-4b58-ab08-abe39767cf33',
      status: 'releasing',
      rootPath: '/media/manga/Mdx Series',
      qualityProfileId: h.qpId,
      titleEnglish: 'Mdx Series',
    });
    const res = await POST(req(String(mid), cookie), {
      params: Promise.resolve({ id: String(mid) }),
    });
    expect(res.status).toBe(202);
    const vol = await listJobsByKind('mangadex_volume_hydrate');
    expect(
      vol.some((j) => (JSON.parse(j.payloadJson) as { seriesId: number }).seriesId === mid),
    ).toBe(true);
  });

  it('also queues ebook_hydrate and book_series_detect for ebook series', async () => {
    const cookie = await adminCookie();
    const eid = await insertSeries({
      anilistId: 5050,
      contentType: 'ebook',
      status: 'finished',
      rootPath: '/media/ebooks/Ebook Series',
      qualityProfileId: h.qpId,
      titleEnglish: 'Ebook Series',
    });
    const res = await POST(req(String(eid), cookie), {
      params: Promise.resolve({ id: String(eid) }),
    });
    expect(res.status).toBe(202);
    const ebook = await listJobsByKind('ebook_hydrate');
    expect(
      ebook.some((j) => (JSON.parse(j.payloadJson) as { seriesId: number }).seriesId === eid),
    ).toBe(true);
    const detect = await listJobsByKind('book_series_detect');
    expect(
      detect.some((j) => (JSON.parse(j.payloadJson) as { seriesId: number }).seriesId === eid),
    ).toBe(true);
  });

  it('queues book_series_detect for audiobook series', async () => {
    const cookie = await adminCookie();
    const aid = await insertSeries({
      anilistId: 6060,
      contentType: 'audiobook',
      status: 'finished',
      rootPath: '/media/audiobooks/Audio Series',
      qualityProfileId: h.qpId,
      titleEnglish: 'Audio Series',
    });
    const res = await POST(req(String(aid), cookie), {
      params: Promise.resolve({ id: String(aid) }),
    });
    expect(res.status).toBe(202);
    const detect = await listJobsByKind('book_series_detect');
    expect(
      detect.some((j) => (JSON.parse(j.payloadJson) as { seriesId: number }).seriesId === aid),
    ).toBe(true);
  });

  it('does NOT queue book_series_detect for manga series', async () => {
    const cookie = await adminCookie();
    // h.seriesId is the default manga series from seed
    const res = await POST(req(String(h.seriesId), cookie), {
      params: Promise.resolve({ id: String(h.seriesId) }),
    });
    expect(res.status).toBe(202);
    const detect = await listJobsByKind('book_series_detect');
    expect(
      detect.some(
        (j) => (JSON.parse(j.payloadJson) as { seriesId: number }).seriesId === h.seriesId,
      ),
    ).toBe(false);
  });

  describe('routes each series to the hydrate jobs that can refresh it', () => {
    async function kindsFor(seriesId: number): Promise<string[]> {
      const kinds = [
        'metadata_hydrate',
        'mal_hydrate',
        'comicvine_hydrate',
        'novel_updates_hydrate',
        'novel_updates_chapter_sync',
        'mangadex_volume_hydrate',
        'googlebooks_hydrate',
        'ebook_hydrate',
        'audiobook_hydrate',
      ];
      const out: string[] = [];
      for (const k of kinds) {
        const rows = await listJobsByKind(k);
        if (
          rows.some(
            (j) => (JSON.parse(j.payloadJson) as { seriesId: number }).seriesId === seriesId,
          )
        )
          out.push(k);
      }
      return out;
    }
    async function refresh(id: number): Promise<void> {
      const cookie = await adminCookie();
      const res = await POST(req(String(id), cookie), {
        params: Promise.resolve({ id: String(id) }),
      });
      expect(res.status).toBe(202);
    }

    it('comic -> comicvine_hydrate only', async () => {
      const id = await insertSeries({
        contentType: 'comic',
        comicvineId: 18847,
        status: 'finished',
        rootPath: '/media/comics/Watchmen',
        qualityProfileId: h.qpId,
        titleEnglish: 'Watchmen',
        granularity: 'chapter',
      });
      await refresh(id);
      expect(await kindsFor(id)).toEqual(['comicvine_hydrate']);
    });

    it('MAL-only manga -> mal_hydrate', async () => {
      const id = await insertSeries({
        contentType: 'manga',
        anilistId: null,
        malId: 2,
        status: 'releasing',
        rootPath: '/media/comics/Berserk',
        qualityProfileId: h.qpId,
        titleEnglish: 'Berserk',
      });
      await refresh(id);
      expect(await kindsFor(id)).toEqual(['mal_hydrate']);
    });

    it('MangaDex-only manga -> metadata_hydrate (which chains MangaDex) + volume hydrate', async () => {
      const id = await insertSeries({
        contentType: 'manga',
        anilistId: null,
        mangadexId: 'md-1',
        status: 'releasing',
        rootPath: '/media/comics/Md',
        qualityProfileId: h.qpId,
        titleEnglish: 'Md',
      });
      await refresh(id);
      expect(await kindsFor(id)).toEqual(['metadata_hydrate', 'mangadex_volume_hydrate']);
    });

    it('light novel with a NovelUpdates link -> NU hydrate + chapter sync, no MangaDex', async () => {
      const id = await insertSeries({
        contentType: 'light_novel',
        anilistId: 777,
        mangadexId: 'adaptation-id',
        novelUpdatesSlug: 'some-novel',
        novelUpdatesId: 12,
        status: 'releasing',
        rootPath: '/media/books/Some Novel',
        qualityProfileId: h.qpId,
        titleEnglish: 'Some Novel',
      });
      await refresh(id);
      expect(await kindsFor(id)).toEqual([
        'metadata_hydrate',
        'novel_updates_hydrate',
        'novel_updates_chapter_sync',
        'googlebooks_hydrate',
      ]);
    });

    it('audiobook -> audiobook_hydrate, no metadata_hydrate', async () => {
      const id = await insertSeries({
        contentType: 'audiobook',
        status: 'finished',
        rootPath: '/media/audiobooks/A',
        qualityProfileId: h.qpId,
        titleEnglish: 'A',
      });
      await refresh(id);
      expect(await kindsFor(id)).toEqual(['audiobook_hydrate']);
    });
  });

  it('404s for a missing series', async () => {
    const cookie = await adminCookie();
    const res = await POST(req('99999', cookie), { params: Promise.resolve({ id: '99999' }) });
    expect(res.status).toBe(404);
  });
});
