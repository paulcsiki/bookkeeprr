import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedDb, type SeedHandle } from '../helpers/seed';
import { getSeries, insertSeries, updateSeriesMetadata } from '@/server/db/series';
import { queryAuditEvents } from '@/server/db/audit';

let h: SeedHandle;
beforeEach(async () => {
  h = await seedDb({ skipDefaultSeries: true });
});
afterEach(() => h.cleanup());

describe('automatic future -> none switch', () => {
  it('stamps the series and records a system audit event', async () => {
    const id = await insertSeries({
      contentType: 'manga',
      titleEnglish: 'Done Manga',
      status: 'releasing',
      rootPath: '/m/done',
      qualityProfileId: h.qpId,
      monitoring: 'future',
    });
    await updateSeriesMetadata(id, { status: 'finished' });

    const row = await getSeries(id);
    expect(row?.monitoring).toBe('none');
    expect(row?.monitoringAutoDisabledAt).toBeInstanceOf(Date);

    const { rows } = await queryAuditEvents({}, { limit: 10, offset: 0 });
    const ev = rows.find((r) => r.action === 'series.monitoring_auto_disabled');
    expect(ev?.targetId).toBe(String(id));
    expect(ev?.actorKind).toBe('system');
  });

  it('leaves an ongoing series alone', async () => {
    const id = await insertSeries({
      contentType: 'manga',
      titleEnglish: 'Ongoing',
      status: 'releasing',
      rootPath: '/m/ongoing',
      qualityProfileId: h.qpId,
      monitoring: 'future',
    });
    await updateSeriesMetadata(id, { totalVolumes: 12 });
    const row = await getSeries(id);
    expect(row?.monitoring).toBe('future');
    expect(row?.monitoringAutoDisabledAt).toBeNull();
  });
});
