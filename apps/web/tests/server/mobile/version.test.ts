import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { LATEST_MOBILE_APP } from '@bookkeeprr/logic';
import { seedDb, type SeedHandle } from '../../integration/helpers/seed';
import { GET } from '@/app/api/mobile/version/route';
import { MIN_SUPPORTED_MOBILE_VERSION, getCurrentServerVersion } from '@/server/mobile/version';

describe('GET /api/mobile/version', () => {
  let h: SeedHandle;
  beforeEach(async () => {
    h = await seedDb({ skipDefaultSeries: true });
  });
  afterEach(() => h.cleanup());

  it('returns the current server version and minimum supported mobile version', async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const body = (await res.json()) as { current: string; min_supported: string };
    expect(body.current).toBe(getCurrentServerVersion());
    expect(body.min_supported).toBe(MIN_SUPPORTED_MOBILE_VERSION);
  });

  it('current is a non-empty semver-shaped string from package.json', async () => {
    const res = await GET();
    const body = (await res.json()) as { current: string };
    expect(body.current.length).toBeGreaterThan(0);
    expect(body.current).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('advertises the latest app version and store links', async () => {
    const res = await GET();
    const body = (await res.json()) as {
      app_latest: string | null;
      app_store_url: string;
      play_store_url: string;
    };
    expect(body.app_latest).toBe(LATEST_MOBILE_APP.version);
    expect(body.app_store_url).toBe(LATEST_MOBILE_APP.appStoreUrl);
    expect(body.play_store_url).toBe(LATEST_MOBILE_APP.playStoreUrl);
  });

  it('BOOKKEEPRR_MOBILE_LATEST_VERSION overrides the version', async () => {
    vi.stubEnv('BOOKKEEPRR_MOBILE_LATEST_VERSION', '9.9.9');
    try {
      const body = (await (await GET()).json()) as { app_latest: string | null };
      expect(body.app_latest).toBe('9.9.9');
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
