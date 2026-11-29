/* eslint-disable */
// Acquisition-journey e2e seed - runs *inside* the bookkeeprr container via
// `docker exec` (same pattern as activity-seed.cjs). Raw SQL only (no app
// modules) so it survives internal refactors.
//
// Usage: node acquisition-seed.cjs '<json op>'
//   {"op":"init"}
//       A manga series with volumes 1-3: volumes 1 and 2 each have a release
//       and a 'queued' download, volume 3 has none but a pending
//       series_release_search job (scheduled far in the future so the worker
//       never claims it) makes it read as "Searching". A second series with
//       its own queued download proves the Activity series filter.
//   {"op":"future","title":"..."}
//       (title is optional; default "Seed Future Series")
//       A manga series on 'future' monitoring with volumes 1-4 and a frozen
//       floor of 3: volumes 1-3 are the unmonitored backlog, volume 4 is new.
//   {"op":"dates","seriesId":N,"dates":{"3":"2026-11-10"}}
//       Set volume release dates (volume number -> ISO date, noon UTC) so the
//       volumes show on the calendar.
//   {"op":"bulk","titles":["..."],"contentType":"manga"}
//       Plain series rows (no volumes), one per title, in order.
//   {"op":"file","title":"...","contentType":"ebook","file":"sample.pdf"}
//       A series with volume 1 backed by an existing /media file.
//   {"op":"forcegrab"}
//       A series with two magnet releases: `own` (permanently rejected, its
//       own download row failed) and `blocked` (its info-hash belongs to a
//       failed download of a different release).
//   {"op":"search","seriesId":N}
//       Enqueue a series_release_search job that the worker can claim now.
//   {"op":"grabs","seriesId":N}
//       Downloads, releases and release-search jobs (all / completed) for a series.
//   {"op":"download","id":N,"status":"downloading","progress":0.4}
//       Move one download row to a new status / progress.
//   {"op":"own","seriesId":N,"volumeId":N,"downloadId":N}
//       Link a library file to the volume and mark its download imported.
//
// Prints a JSON blob to stdout.
const fs = require('node:fs');
const path = require('node:path');

const MEDIA_ROOT = process.env.BOOKKEEPRR_MEDIA_ROOT || '/media';
const DB_PATH =
  process.env.BOOKKEEPRR_DB_PATH ||
  (process.env.BOOKKEEPRR_CONFIG_DIR
    ? path.join(process.env.BOOKKEEPRR_CONFIG_DIR, 'bookkeeprr.db')
    : path.resolve('bookkeeprr.dev.db'));

const Database = require('better-sqlite3');
const db = new Database(DB_PATH);
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

const cmd = JSON.parse(process.argv[2] || '{"op":"init"}');
const now = Date.now();

function qualityProfileId() {
  const qp = db.prepare('SELECT id FROM quality_profiles ORDER BY id LIMIT 1').get();
  if (qp) return qp.id;
  return db.prepare("INSERT INTO quality_profiles (name) VALUES ('seed')").run().lastInsertRowid;
}

function insertSeries(title, qpId) {
  return db
    .prepare(
      `INSERT INTO series
        (content_type, title_english, status, root_path, monitoring, granularity,
         quality_profile_id, extra_search_terms_json, added_at, updated_at)
       VALUES ('manga', ?, 'releasing', ?, 'all', 'volume', ?, '[]', ?, ?)`,
    )
    .run(title, path.join(MEDIA_ROOT, title), qpId, now, now).lastInsertRowid;
}

function insertVolume(seriesId, number) {
  return db
    .prepare(`INSERT INTO volumes (series_id, number, metadata_json) VALUES (?, ?, '{}')`)
    .run(seriesId, number).lastInsertRowid;
}

function insertRelease(seriesId, indexerId, title, number) {
  return db
    .prepare(
      `INSERT INTO releases
        (series_id, indexer_id, indexer_guid, title, link, target_kind,
         target_low, target_high, size_bytes, seeders, leechers, published_at, discovered_at)
       VALUES (?, ?, ?, ?, ?, 'volume', ?, ?, 1048576, 10, 1, ?, ?)`,
    )
    .run(
      seriesId,
      indexerId,
      `seed-acq-guid-${seriesId}-${number}`,
      title,
      `http://mock-nyaa:8080/seed-acq-${seriesId}-${number}.torrent`,
      number,
      number,
      now,
      now,
    ).lastInsertRowid;
}

function insertDownload(releaseId, hash) {
  return db
    .prepare(
      `INSERT INTO downloads (release_id, client, client_ref, status, added_at, last_progress_at)
       VALUES (?, 'qbittorrent', ?, 'queued', ?, ?)`,
    )
    .run(releaseId, hash, now, now).lastInsertRowid;
}

let out;
if (cmd.op === 'init') {
  const qpId = qualityProfileId();
  const indexerId = db
    .prepare(
      `INSERT INTO indexers (kind, name, base_url, config_json, enabled)
       VALUES ('nyaa', 'Seed Acq Indexer', 'http://mock-nyaa:8080', '{}', 1)`,
    )
    .run().lastInsertRowid;

  const seriesId = insertSeries('Seed Journey Series', qpId);
  const volumeIds = [1, 2, 3].map((n) => insertVolume(seriesId, n));
  const titles = [1, 2].map((n) => `[SeedGroup] Seed Journey Series v0${n} (journey e2e)`);
  const releaseIds = titles.map((t, i) => insertRelease(seriesId, indexerId, t, i + 1));
  const downloadIds = releaseIds.map((r, i) =>
    insertDownload(r, `${String(i + 1).repeat(8)}aaaabbbbccccddddeeeeffff00001111`),
  );
  // Volume 3: a search in progress. Far-future scheduled_for keeps the worker
  // from claiming it; the acquisition endpoint counts pending jobs regardless.
  const jobId = db
    .prepare(
      `INSERT INTO jobs (kind, status, scheduled_for, payload_json)
       VALUES ('series_release_search', 'pending', ?, ?)`,
    )
    .run(4102444800000, JSON.stringify({ seriesId })).lastInsertRowid;

  const otherSeriesId = insertSeries('Seed Other Series', qpId);
  insertVolume(otherSeriesId, 1);
  const otherTitle = '[SeedGroup] Seed Other Series v01 (journey e2e)';
  const otherReleaseId = insertRelease(otherSeriesId, indexerId, otherTitle, 1);
  const otherDownloadId = insertDownload(
    otherReleaseId,
    '9999999999aaaabbbbccccddddeeeeffff000011',
  );

  out = {
    seriesId,
    volumeIds,
    releaseTitles: titles,
    downloadIds,
    jobId,
    otherSeriesId,
    otherReleaseTitle: otherTitle,
    otherDownloadId,
  };
} else if (cmd.op === 'future') {
  const qpId = qualityProfileId();
  const seriesId = insertSeries(cmd.title || 'Seed Future Series', qpId);
  db.prepare(
    `UPDATE series SET monitoring = 'future', future_floor = 3, total_volumes = 4 WHERE id = ?`,
  ).run(seriesId);
  const volumeIds = [1, 2, 3, 4].map((n) => insertVolume(seriesId, n));
  out = { seriesId, volumeIds };
} else if (cmd.op === 'dates') {
  const upd = db.prepare('UPDATE volumes SET release_date = ? WHERE series_id = ? AND number = ?');
  for (const [num, day] of Object.entries(cmd.dates)) {
    upd.run(Date.parse(`${day}T12:00:00.000Z`), cmd.seriesId, Number(num));
  }
  out = { ok: true };
} else if (cmd.op === 'bulk') {
  const qpId = qualityProfileId();
  const ids = [];
  for (const title of cmd.titles) {
    const id = db
      .prepare(
        `INSERT INTO series
          (content_type, title_english, status, root_path, monitoring, granularity,
           quality_profile_id, extra_search_terms_json, added_at, updated_at)
         VALUES (?, ?, 'releasing', ?, 'all', 'volume', ?, '[]', ?, ?)`,
      )
      .run(
        cmd.contentType || 'manga',
        title,
        path.join(MEDIA_ROOT, title),
        qpId,
        now,
        now,
      ).lastInsertRowid;
    ids.push(id);
  }
  out = { ids };
} else if (cmd.op === 'file') {
  const qpId = qualityProfileId();
  const seriesId = db
    .prepare(
      `INSERT INTO series
        (content_type, title_english, status, root_path, monitoring, granularity,
         quality_profile_id, extra_search_terms_json, added_at, updated_at)
       VALUES (?, ?, 'releasing', ?, 'all', 'volume', ?, '[]', ?, ?)`,
    )
    .run(
      cmd.contentType,
      cmd.title,
      path.join(MEDIA_ROOT, cmd.title),
      qpId,
      now,
      now,
    ).lastInsertRowid;
  const volumeId = insertVolume(seriesId, 1);
  const filePath = path.join(MEDIA_ROOT, cmd.file);
  const size = fs.existsSync(filePath) ? fs.statSync(filePath).size : 0;
  db.prepare(
    `INSERT INTO library_files (series_id, volume_id, path, size_bytes, imported_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(seriesId, volumeId, filePath, size, now);
  out = { seriesId, volumeId };
} else if (cmd.op === 'forcegrab') {
  const qpId = qualityProfileId();
  const indexerId = db
    .prepare(
      `INSERT INTO indexers (kind, name, base_url, config_json, enabled)
       VALUES ('nyaa', 'Seed Force Indexer', 'http://mock-nyaa:8080', '{}', 1)`,
    )
    .run().lastInsertRowid;
  const seriesId = insertSeries('Force Grab Series', qpId);
  const HASH_OWN = 'a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1';
  const HASH_BLOCKED = 'b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2';
  const mk = (n, title, hash) =>
    db
      .prepare(
        `INSERT INTO releases
          (series_id, indexer_id, indexer_guid, title, link, target_kind,
           target_low, target_high, size_bytes, seeders, leechers, published_at, discovered_at)
         VALUES (?, ?, ?, ?, ?, 'volume', ?, ?, 1048576, 10, 1, ?, ?)`,
      )
      .run(
        seriesId,
        indexerId,
        `seed-force-${n}`,
        title,
        `magnet:?xt=urn:btih:${hash}&dn=${n}`,
        n,
        n,
        now,
        now,
      ).lastInsertRowid;
  const failedDl = (releaseId, hash) =>
    db
      .prepare(
        `INSERT INTO downloads (release_id, client, client_ref, status, added_at, last_progress_at)
         VALUES (?, 'qbittorrent', ?, 'failed', ?, ?)`,
      )
      .run(releaseId, hash, now, now).lastInsertRowid;
  const ownReleaseId = mk(1, 'Force Own Release', HASH_OWN);
  db.prepare(
    `UPDATE releases SET rejected_at = ?, rejection_reason = 'e2e rejected' WHERE id = ?`,
  ).run(now, ownReleaseId);
  const ownDownloadId = failedDl(ownReleaseId, HASH_OWN);
  const blockedReleaseId = mk(2, 'Force Blocked Release', HASH_BLOCKED);
  const otherReleaseId = mk(3, 'Force Other Release', 'c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3');
  const otherDownloadId = failedDl(otherReleaseId, HASH_BLOCKED);
  out = { seriesId, ownReleaseId, ownDownloadId, blockedReleaseId, otherDownloadId };
} else if (cmd.op === 'search') {
  const jobId = db
    .prepare(
      `INSERT INTO jobs (kind, status, scheduled_for, payload_json)
       VALUES ('series_release_search', 'pending', ?, ?)`,
    )
    .run(now, JSON.stringify({ seriesId: cmd.seriesId })).lastInsertRowid;
  out = { jobId };
} else if (cmd.op === 'grabs') {
  const downloads = db
    .prepare(
      `SELECT COUNT(*) AS n FROM downloads d JOIN releases r ON r.id = d.release_id WHERE r.series_id = ?`,
    )
    .get(cmd.seriesId).n;
  const releases = db
    .prepare(`SELECT COUNT(*) AS n FROM releases WHERE series_id = ?`)
    .get(cmd.seriesId).n;
  const jobCount = (extra) =>
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM jobs
          WHERE kind = 'series_release_search' ${extra}
            AND json_extract(payload_json, '$.seriesId') = ?`,
      )
      .get(cmd.seriesId).n;
  const results = db
    .prepare(
      `SELECT status, result_json AS result, error FROM jobs
        WHERE kind = 'series_release_search' AND json_extract(payload_json, '$.seriesId') = ?
        ORDER BY id`,
    )
    .all(cmd.seriesId);
  const rel = db
    .prepare(
      `SELECT title, target_kind AS kind, target_low AS low, target_high AS high,
              grab_failed_at AS failedAt, grab_attempts AS attempts, rejected_at AS rejectedAt
         FROM releases WHERE series_id = ?`,
    )
    .all(cmd.seriesId);
  out = {
    results,
    rel,
    downloads,
    releases,
    searches: jobCount(''),
    searchesDone: jobCount("AND status = 'completed'"),
  };
} else if (cmd.op === 'download') {
  db.prepare(
    `UPDATE downloads SET status = ?, progress = ?, last_progress_at = ?,
       completed_at = CASE WHEN ? IN ('completed', 'importing') THEN ? ELSE completed_at END
     WHERE id = ?`,
  ).run(cmd.status, cmd.progress ?? null, now, cmd.status, now, cmd.id);
  out = { ok: true };
} else if (cmd.op === 'own') {
  const series = db.prepare('SELECT root_path FROM series WHERE id = ?').get(cmd.seriesId);
  const vol = db.prepare('SELECT number FROM volumes WHERE id = ?').get(cmd.volumeId);
  fs.mkdirSync(series.root_path, { recursive: true });
  const filePath = path.join(series.root_path, `Volume ${String(vol.number).padStart(2, '0')}.cbz`);
  fs.writeFileSync(filePath, 'seed');
  const tx = db.transaction(() => {
    db.prepare(
      `INSERT INTO library_files (series_id, volume_id, path, size_bytes, imported_at)
       VALUES (?, ?, ?, 4, ?)`,
    ).run(cmd.seriesId, cmd.volumeId, filePath, now);
    db.prepare(
      `UPDATE downloads SET status = 'imported', progress = 1, imported_at = ? WHERE id = ?`,
    ).run(now, cmd.downloadId);
  });
  tx();
  out = { ok: true, path: filePath };
} else {
  throw new Error(`acquisition-seed: unknown op ${cmd.op}`);
}

db.close();
process.stdout.write(JSON.stringify(out));
