import { z } from 'zod';

/**
 * Shared reader contracts: the manifest the player UI consumes, the progress
 * record persisted per readable, and the `readableKey` helpers that address a
 * readable thing (a paged file or an audio volume).
 *
 * This file is RN-safe: it depends only on zod, never on Node built-ins, so
 * both the web app and the React Native app can import it.
 */

/**
 * A parsed readableKey. Either a paged file (`page:file:<id>`) or an audio
 * volume (`audio:vol:<id>`).
 */
export type ReadableKeyParsed =
  { kind: 'page'; fileId: number } | { kind: 'audio'; volumeId: number };

/** Serialize a parsed readableKey into its string form. */
export function buildReadableKey(p: ReadableKeyParsed): string {
  return p.kind === 'page' ? `page:file:${p.fileId}` : `audio:vol:${p.volumeId}`;
}

const PAGE_KEY_RE = /^page:file:(\d+)$/;
const AUDIO_KEY_RE = /^audio:vol:(\d+)$/;

/** Parse a readableKey string, throwing on malformed input. */
export function parseReadableKey(s: string): ReadableKeyParsed {
  const page = PAGE_KEY_RE.exec(s);
  if (page) {
    return { kind: 'page', fileId: Number(page[1]) };
  }
  const audio = AUDIO_KEY_RE.exec(s);
  if (audio) {
    return { kind: 'audio', volumeId: Number(audio[1]) };
  }
  throw new Error('invalid readableKey: ' + s);
}

/** Which player renders a readable. */
export const ReaderKind = z.enum(['text', 'comics', 'audio']);
export type ReaderKind = z.infer<typeof ReaderKind>;

/** Source container/format of a readable. */
export const ReaderFormat = z.enum([
  'epub',
  'pdf',
  'cbz',
  'cbr',
  'zip',
  'rar',
  '7z',
  'audio',
  'mobi',
  'azw3',
]);
export type ReaderFormat = z.infer<typeof ReaderFormat>;

/**
 * A resume locator. EPUBs use spine index + page within the item; paged
 * formats use a page number; audio uses seconds; foliate-rendered formats
 * (mobi/azw3) use a 0..1 reading fraction (`view.goToFraction`). Null when no
 * precise location is known.
 *
 * EPUB `pageInItem` is always an integer page (column) index, 0 when unknown,
 * so every client can read it. The web reader's scroll mode also writes
 * `scrollFrac`, its 0..1 scroll offset within the spine item; a locator without
 * it opens scroll mode at the top of the item.
 */
export const LocatorSchema = z
  .union([
    z.object({
      spineIdx: z.number(),
      pageInItem: z.number(),
      scrollFrac: z.number().min(0).max(1).optional(),
    }),
    z.object({ page: z.number() }),
    z.object({ sec: z.number() }),
    z.object({ frac: z.number() }),
  ])
  .nullable();
export type ReaderLocator = z.infer<typeof LocatorSchema>;

/** Persisted reading progress for a single readable. */
export const ReaderProgressSchema = z.object({
  readableKey: z.string(),
  position: z.number(),
  locator: LocatorSchema,
  finished: z.boolean(),
  restartedFromFinish: z.boolean(),
});
export type ReaderProgress = z.infer<typeof ReaderProgressSchema>;

/** One entry in an EPUB-style spine. */
export const SpineItemSchema = z.object({
  idx: z.number(),
  href: z.string(),
  id: z.string().optional(),
  mediaType: z.string().optional(),
});
export type SpineItem = z.infer<typeof SpineItemSchema>;

/** One table-of-contents entry. */
export const TocEntrySchema = z.object({
  label: z.string(),
  href: z.string(),
  /** EPUB target: the resolved spine index this entry jumps to. */
  spineIdx: z.number().optional(),
  /** PDF target: the 1-based page number this entry jumps to. */
  page: z.number().optional(),
  /** Nesting depth (0 = top level). Absent from older servers; treat as 0. */
  depth: z.number().int().min(0).optional(),
});
export type TocEntry = z.infer<typeof TocEntrySchema>;

/** One audio track within a multi-file audio volume. */
export const AudioTrackSchema = z.object({
  idx: z.number(),
  fileId: z.number(),
  durationSec: z.number().nullable(),
  title: z.string().optional(),
});
export type AudioTrack = z.infer<typeof AudioTrackSchema>;

/** A chapter marker, addressed by time (audio) or page (paged). */
export const ChapterMarkSchema = z.object({
  title: z.string(),
  startSec: z.number().optional(),
  startPage: z.number().optional(),
});
export type ChapterMark = z.infer<typeof ChapterMarkSchema>;

/** Everything a player needs to render and resume a readable. */
export const ReaderManifestSchema = z.object({
  readableKey: z.string(),
  contentType: z.string(),
  reader: ReaderKind,
  format: ReaderFormat,
  title: z.string(),
  author: z.string().nullable().optional(),
  seriesId: z.number(),
  volumeId: z.number().nullable().optional(),
  coverUrl: z.string().nullable().optional(),
  volumeLabel: z.string().nullable().optional(),
  pageCount: z.number().optional(),
  /**
   * For EPUBs: the directory the OPF lives in (e.g. `OEBPS`). Spine/TOC hrefs
   * are OPF-relative; the player joins this with each href to address the zip
   * entry the resource route serves. Empty string when the OPF is at the root.
   */
  opfDir: z.string().optional(),
  spine: z.array(SpineItemSchema).optional(),
  toc: z.array(TocEntrySchema).optional(),
  tracks: z.array(AudioTrackSchema).optional(),
  chapters: z.array(ChapterMarkSchema).optional(),
  totalSec: z.number().nullable().optional(),
  /**
   * For EPUBs: a short-lived, HMAC-signed token scoped to this `{fileId,
   * userId}`. The RN reader appends it as `?token=` on the EPUB resource route
   * so sub-resources (CSS / <img> / fonts) authenticate without leaking the
   * long-lived account bearer into URLs. Absent for non-EPUB formats and from
   * older servers (the reader degrades gracefully).
   */
  epubResourceToken: z.string().optional(),
  /**
   * The next owned volume of the same series (smallest volume number above
   * this one that has a file), for the reader's "Up next" card. Absent when
   * there is none, for single-file readables without a volume, and from older
   * servers. Open it with `fileId` (paged) or `volumeId` (audio).
   */
  upNext: z
    .object({
      volumeId: z.number(),
      title: z.string(),
      reader: ReaderKind,
      fileId: z.number().nullable(),
      coverUrl: z.string().nullable().optional(),
    })
    .optional(),
  progress: ReaderProgressSchema,
});
export type ReaderManifest = z.infer<typeof ReaderManifestSchema>;

/**
 * A saved place in a readable. `position` is the same 0..1 coordinate the
 * progress record uses and `locator` the same format-specific resume target,
 * so jumping to a bookmark is a progress seek. `label` is the human "where"
 * (e.g. `Page 34`, `Chapter 3 · 41%`, `Chapter 4 · 21:08`) and `excerpt` an
 * optional "what" (chapter title or a short quote).
 */
export const ReaderBookmarkSchema = z.object({
  id: z.number().int(),
  readableKey: z.string(),
  position: z.number(),
  locator: LocatorSchema,
  label: z.string(),
  excerpt: z.string().nullable(),
  note: z.string().nullable(),
  deviceName: z.string().nullable(),
  /** ISO-8601 creation time. */
  createdAt: z.string(),
});
export type ReaderBookmark = z.infer<typeof ReaderBookmarkSchema>;

/** Longest stored bookmark label; longer ones are cut with an ellipsis. */
export const BOOKMARK_LABEL_MAX = 200;
/** Longest stored bookmark excerpt; longer ones are cut with an ellipsis. */
export const BOOKMARK_EXCERPT_MAX = 500;

/**
 * Cut `text` to at most `max` UTF-16 units, ending in an ellipsis when cut.
 * Never splits a surrogate pair. Clients build labels from chapter titles,
 * which can be arbitrarily long, so the server and clients truncate rather
 * than reject.
 */
export function truncateBookmarkText(text: string, max: number): string {
  if (text.length <= max) return text;
  let end = Math.max(0, max - 1);
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1; // high surrogate: drop the half pair
  return `${text.slice(0, end).trimEnd()}\u2026`;
}

/** The POST body for creating a bookmark. */
export const CreateReaderBookmarkSchema = z
  .object({
    position: z.number().min(0).max(1),
    locator: LocatorSchema.optional(),
    label: z
      .string()
      .trim()
      .min(1)
      .transform((v) => truncateBookmarkText(v, BOOKMARK_LABEL_MAX)),
    excerpt: z
      .string()
      .transform((v) => truncateBookmarkText(v, BOOKMARK_EXCERPT_MAX))
      .nullable()
      .optional(),
    note: z.string().max(2000).nullable().optional(),
    deviceName: z.string().max(256).nullable().optional(),
  })
  .strict();
export type CreateReaderBookmark = z.infer<typeof CreateReaderBookmarkSchema>;

/** `GET /api/reader/bookmarks/{readableKey}` response. */
export const ReaderBookmarkListSchema = z.object({
  bookmarks: z.array(ReaderBookmarkSchema),
});
export type ReaderBookmarkList = z.infer<typeof ReaderBookmarkListSchema>;
