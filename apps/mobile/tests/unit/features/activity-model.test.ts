import type { Download } from '@/api/schemas';
import {
  activeTasks,
  bucketize,
  canPause,
  canRemoveQueued,
  clientName,
  dayLabel,
  doneInLabel,
  FAILURE_COPY,
  failureGroups,
  failureReason,
  historyDays,
  historyNote,
  queueMeta,
  queuePct,
  queueState,
  queueSummary,
  relativeTime,
  taskName,
  taskTone,
} from '@/features/activity/model';

const NOW = Date.parse('2026-05-26T12:00:00Z');

function dl(over: Partial<Download> & { id: number }): Download {
  return {
    qbtHash: `h${over.id}`,
    status: 'downloading',
    addedAt: '2026-05-26T08:00:00Z',
    completedAt: null,
    importedAt: null,
    error: null,
    release: null,
    series: null,
    ...over,
  };
}

describe('queue state', () => {
  it('maps API rows to the design states', () => {
    expect(queueState(dl({ id: 1, progress: 0.5, seeds: 3, downloadSpeed: 100 }), NOW)).toBe(
      'downloading',
    );
    expect(queueState(dl({ id: 2, paused: true, progress: 0.5 }), NOW)).toBe('paused');
    expect(queueState(dl({ id: 3, progress: 0.4, seeds: 0, downloadSpeed: 0 }), NOW)).toBe(
      'stalling',
    );
    expect(queueState(dl({ id: 4, status: 'queued' }), NOW)).toBe('queued');
    expect(queueState(dl({ id: 5, status: 'importing' }), NOW)).toBe('importing');
    expect(
      queueState(dl({ id: 6, status: 'completed', completedAt: '2026-05-26T11:00:00Z' }), NOW),
    ).toBe('waiting');
  });

  it('pause applies to any torrent client, never Suwayomi or importing rows', () => {
    expect(canPause(dl({ id: 1, client: 'qbittorrent' }), NOW)).toBe(true);
    expect(canPause(dl({ id: 2, client: 'rtorrent', paused: true }), NOW)).toBe(true);
    expect(canPause(dl({ id: 3 }), NOW)).toBe(true); // older servers omit client
    expect(canPause(dl({ id: 4, client: 'suwayomi' }), NOW)).toBe(false);
    expect(canPause(dl({ id: 5, status: 'importing' }), NOW)).toBe(false);
  });

  it('names clients and falls back generically', () => {
    expect(clientName('qbittorrent')).toBe('qBittorrent');
    expect(clientName('rtorrent')).toBe('rTorrent');
    expect(clientName(null)).toBe('download client');
  });

  it('builds the meta line and progress', () => {
    const d = dl({
      id: 1,
      progress: 0.5,
      sizeBytes: 100 * 1024 ** 2,
      downloadSpeed: 1024 ** 2,
      eta: 50,
      seeds: 7,
    });
    expect(queueMeta(d, NOW)).toBe('50.0 MiB / 100.0 MiB · 1.0 MiB/s · 50s left · 7 seeders');
    expect(queuePct(d, NOW)).toBe(50);
    expect(queuePct(dl({ id: 2, status: 'importing' }), NOW)).toBe(100);
    expect(queueMeta(dl({ id: 3, paused: true, progress: 0.2 }), NOW)).toBe('Paused');
  });

  it('summarises the queue', () => {
    const s = queueSummary(
      [
        dl({ id: 1, progress: 0.5, sizeBytes: 200, downloadSpeed: 10, eta: 30, seeds: 2 }),
        dl({ id: 2, progress: 0.5, sizeBytes: 100, downloadSpeed: 5, eta: 90, seeds: 2 }),
        dl({ id: 3, status: 'importing' }),
      ],
      NOW,
    );
    expect(s).toEqual({ downloading: 2, importing: 1, speed: 15, left: 150, doneIn: 90 });
    expect(doneInLabel(90)).toBe('~2 min');
    expect(doneInLabel(null)).toBe('-');
  });
});

describe('buckets', () => {
  it('splits queue, blocked and history, hides pending removals', () => {
    const rows = [
      dl({ id: 1 }),
      dl({ id: 2, status: 'failed', error: 'stalled-5m' }),
      dl({ id: 3, status: 'imported' }),
      dl({ id: 4, status: 'completed', completedAt: '2026-05-20T00:00:00Z' }),
      dl({ id: 5, status: 'brand-new-status' }),
      dl({ id: 6, status: 'queued' }),
    ];
    const b = bucketize(rows, NOW, new Set([6]));
    expect(b.queue.map((d) => d.id)).toEqual([1]);
    expect(b.blocked.map((d) => d.id)).toEqual([2]);
    expect(b.history.map((d) => d.id).sort()).toEqual([3, 4, 5]);
  });
});

describe('blocked', () => {
  it('reads failures as sentences and groups them in order', () => {
    expect(failureReason(dl({ id: 1, status: 'failed', error: 'stalled-5m' }))).toBe(
      'No data for 5 minutes',
    );
    expect(
      failureReason(
        dl({
          id: 2,
          status: 'failed',
          error: 'health check rejected release: x - a.epub (empty-epub)',
        }),
      ),
    ).toBe('The EPUB is empty');
    expect(
      failureReason(
        dl({ id: 3, status: 'failed', error: 'suwayomi download failed after 3 tries' }),
      ),
    ).toBe('Suwayomi gave up after 3 tries');
    // The persisted `qbittorrent-failed` code names whichever torrent client is active.
    expect(
      failureReason(
        dl({ id: 4, status: 'failed', error: 'qbittorrent-failed', client: 'rtorrent' }),
      ),
    ).toBe('rTorrent reported an error');
    expect(
      failureReason(
        dl({ id: 5, status: 'failed', error: 'qbittorrent-failed', client: 'qbittorrent' }),
      ),
    ).toBe('qBittorrent reported an error');
    expect(failureReason(dl({ id: 6, status: 'failed', error: 'qbittorrent-failed' }))).toBe(
      'The torrent client reported an error',
    );
    // Torrent clients' own state codes read as sentences, never raw slugs.
    expect(failureReason(dl({ id: 7, status: 'failed', error: 'qbt-state:missingFiles' }))).toBe(
      'qBittorrent reported "missingFiles"',
    );
    expect(failureReason(dl({ id: 8, status: 'failed', error: 'rtorrent-state:error' }))).toBe(
      'rTorrent reported "error"',
    );
    expect(failureReason(dl({ id: 9, status: 'failed', error: 'rtorrent-failed' }))).toBe(
      'rTorrent reported an error',
    );
    const groups = failureGroups([
      dl({ id: 1, status: 'failed', error: 'no importable files' }),
      dl({ id: 2, status: 'failed', error: 'stalled-5m' }),
    ]);
    expect(groups.map((g) => g.kind)).toEqual(['stalled', 'other']);
  });
});

describe('remove', () => {
  it('a finished download waiting for its import cannot be removed', () => {
    expect(canRemoveQueued('waiting')).toBe(false);
    expect(canRemoveQueued('importing')).toBe(false);
    for (const s of ['downloading', 'queued', 'paused', 'stalling'] as const) {
      expect(canRemoveQueued(s)).toBe(true);
    }
  });
});

describe('failure copy follows the stall policy', () => {
  it('only a failed file check blocks the release', () => {
    expect(FAILURE_COPY.stalled.fix).toBe(
      'Searching again retries. A release that stalls twice is skipped from then on.',
    );
    expect(FAILURE_COPY.health_rejected.fix).toMatch(/blocked/);
    for (const k of ['stalled', 'missing', 'client_failed', 'other'] as const) {
      expect(FAILURE_COPY[k].fix).not.toMatch(/block|skips this one/);
    }
  });
});

describe('history', () => {
  it('groups by day, newest first', () => {
    const days = historyDays(
      [
        dl({ id: 1, status: 'imported', importedAt: '2026-05-25T20:00:00Z' }),
        dl({ id: 2, status: 'imported', importedAt: '2026-05-26T10:00:00Z' }),
        dl({ id: 3, status: 'imported', importedAt: '2026-05-17T10:00:00Z' }),
      ],
      NOW,
    );
    expect(days.map((d) => [d.day, d.rows.map((r) => r.id)])).toEqual([
      ['Today', [2]],
      ['Yesterday', [1]],
      [dayLabel(Date.parse('2026-05-17T10:00:00Z'), NOW), [3]],
    ]);
  });

  it('explains replaced rows', () => {
    expect(historyNote(dl({ id: 1, status: 'superseded' }))).toBe(
      'A better release was imported instead',
    );
    expect(historyNote(dl({ id: 2, status: 'superseded', error: 'stalled-5m' }))).toBe(
      'Searched again for another release',
    );
  });

  it('formats relative time', () => {
    expect(relativeTime('2026-05-26T11:56:00Z', NOW)).toBe('4 min ago');
    expect(relativeTime('2026-05-26T10:00:00Z', NOW)).toBe('2 hours ago');
    expect(relativeTime('2026-05-25T12:00:00Z', NOW)).toBe('Yesterday');
  });
});

describe('tasks', () => {
  it('names kinds and tones statuses', () => {
    expect(taskName('library_rename_all')).toBe('Rename all');
    expect(taskName('some_new_kind')).toBe('Some new kind');
    expect(taskTone('pending')).toBe('waiting');
    expect(taskTone('completed')).toBe('done');
    const job = (status: string) => ({
      id: 1,
      kind: 'x',
      status,
      scheduledFor: '',
      startedAt: null,
      finishedAt: null,
      error: null,
      attempt: 0,
    });
    expect(activeTasks([job('running'), job('pending'), job('failed')])).toBe(2);
  });
});
