import { describe, expect, it } from 'vitest';
import { failureKind } from '../src/failure-kind';

describe('failureKind', () => {
  it.each([
    ['stalled-5m', 'stalled'],
    ['stalled-15m', 'stalled'],
    ['health check rejected release: empty-epub — 0 bytes', 'health_rejected'],
    ['torrent missing from qbittorrent', 'missing'],
    ['chapter missing from suwayomi queue', 'missing'],
    ['download missing from suwayomi', 'missing'],
    ['suwayomi download failed (3 tries)', 'client_failed'],
    ['suwayomi download failed', 'client_failed'],
    ['malformed suwayomi ref', 'client_failed'],
    ['qbittorrent-failed', 'client_failed'],
    ['qbt-state:missingFiles', 'client_failed'],
    ['qbt-state:error', 'client_failed'],
    ['rtorrent-state:hash-failed', 'client_failed'],
    ['series-gone', 'other'],
    ['unlinked', 'other'],
    ['no importable files for ebook (all 3 skipped)', 'other'],
    ['import produced no files (2 failed)', 'other'],
    ['ENOENT: no such file', 'other'],
    [null, 'other'],
  ] as const)('%s -> %s', (input, kind) => {
    expect(failureKind(input)).toBe(kind);
  });
});
