import type { ContentType, SeriesChapter, Volume } from '@/api/schemas';
import type { LibraryStackParamList } from '@/navigation/types';

/**
 * A volume is readable once it's owned — the server sets `libraryFileId` to the
 * first library file backing the volume (audio files included). Missing volumes
 * have nothing to open.
 */
export function isVolumeReadable(v: Pick<Volume, 'libraryFileId'>): boolean {
  return v.libraryFileId != null;
}

const volNum = (v: Pick<Volume, 'number'>): number => {
  const n = typeof v.number === 'number' ? v.number : parseFloat(v.number);
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
};

/**
 * The owned volume a series' Read action opens, shared by the library card and
 * the series Hero: the volume in progress, else the first unfinished owned
 * volume after the furthest finished one, else the first unfinished owned one,
 * else (everything finished) the first owned volume. Null when nothing is owned.
 */
export function pickReadVolume<V extends Pick<Volume, 'number' | 'libraryFileId' | 'read'>>(
  volumes: readonly V[],
): V | null {
  const owned = volumes.filter(isVolumeReadable).sort((a, b) => volNum(a) - volNum(b));
  const reading = owned.find((v) => v.read === 'reading');
  if (reading) return reading;
  let furthest = -1;
  owned.forEach((v, i) => {
    if (v.read === 'finished') furthest = i;
  });
  return (
    owned.slice(furthest + 1).find((v) => v.read !== 'finished') ??
    owned.find((v) => v.read !== 'finished') ??
    owned[0] ??
    null
  );
}

/**
 * The chapter a chapter-file series (manga / comics grabbed chapter by
 * chapter, no volume file) opens: the first unread chapter on disk after the
 * furthest read one, else the first unread on disk, else the first on disk.
 * Null when no chapter has a file.
 */
export function pickReadChapter<C extends Pick<SeriesChapter, 'numberSort' | 'fileId' | 'read'>>(
  chapters: readonly C[],
): C | null {
  const onDisk = chapters
    .filter((c) => c.fileId != null)
    .sort((a, b) => a.numberSort - b.numberSort);
  let furthest = -1;
  onDisk.forEach((c, i) => {
    if (c.read) furthest = i;
  });
  return (
    onDisk.slice(furthest + 1).find((c) => !c.read) ??
    onDisk.find((c) => !c.read) ??
    onDisk[0] ??
    null
  );
}

/**
 * What a series' Read opens, shared by the library card and the Hero: an
 * unfinished owned volume (see `pickReadVolume`); else, for manga and comics,
 * the next unread chapter file (see `pickReadChapter`), so a series whose
 * owned volumes are all finished moves on to its newer chapters; else (all
 * read) the first owned volume, then the first chapter file.
 */
export function pickReadUnit<
  V extends Pick<Volume, 'number' | 'libraryFileId' | 'read'>,
  C extends Pick<SeriesChapter, 'numberSort' | 'fileId' | 'read'>,
>(
  contentType: ContentType,
  volumes: readonly V[],
  chapters: readonly C[] | undefined,
): { kind: 'volume'; volume: V } | { kind: 'chapter'; chapter: C } | null {
  const volume = pickReadVolume(volumes);
  if (volume && volume.read !== 'finished') return { kind: 'volume', volume };
  const chapter =
    contentType === 'manga' || contentType === 'comic' ? pickReadChapter(chapters ?? []) : null;
  if (chapter && (!chapter.read || !volume)) return { kind: 'chapter', chapter };
  return volume ? { kind: 'volume', volume } : null;
}

/**
 * Reader-route params for opening a volume, or `null` when it isn't readable
 * yet (not owned). Audio volumes open by `volumeId` (the player keys off the
 * volume); every paged format opens by its backing `libraryFileId`. Mirrors
 * `ContinueReadingRail` and the web `/read/v/<id>` route.
 */
export function volumeReaderParams(
  contentType: ContentType,
  v: Pick<Volume, 'id' | 'libraryFileId'>,
): LibraryStackParamList['Reader'] | null {
  if (v.libraryFileId == null) return null;
  return contentType === 'audio' ? { volumeId: String(v.id) } : { fileId: String(v.libraryFileId) };
}

/**
 * Accessibility label for a tap-to-read volume row/card. Audiobooks are
 * listened to, not read — keep the copy content-type aware.
 */
export function volumeActionLabel(contentType: ContentType, number: Volume['number']): string {
  return contentType === 'audio'
    ? `Listen to volume ${String(number)}`
    : `Read volume ${String(number)}`;
}
