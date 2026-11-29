import { z } from 'zod';

// Library import (`/api/library/import/scan`, `/api/library/import`). The import
// payloads keep the API's content-type vocabulary (light_novel / audiobook)
// because the server validates the same strings on the way back in; display
// code maps them with `importTypeToApp`.

export const ImportContentType = z.enum(['manga', 'comic', 'light_novel', 'ebook', 'audiobook']);
export type ImportContentType = z.infer<typeof ImportContentType>;

export const ImportCandidate = z.object({
  sourceId: z.string(),
  title: z.string(),
  author: z.string().nullable(),
  year: z.number().int().nullable(),
  isbn: z.string().nullable(),
  coverUrl: z.string().nullable(),
  /** openlibrary | googlebooks | itunes | anilist | comicvine (a newer server may add more). */
  source: z.string(),
  status: z
    .enum(['releasing', 'finished', 'hiatus', 'cancelled'])
    .nullable()
    .optional()
    .catch(null),
});
export type ImportCandidate = z.infer<typeof ImportCandidate>;

export const ImportScanItem = z.object({
  path: z.string(),
  detectedTitle: z.string(),
  contentType: ImportContentType,
  files: z.array(z.string()),
  sizeBytes: z.number(),
});
export type ImportScanItem = z.infer<typeof ImportScanItem>;

export const ImportExistingSeries = z.object({
  seriesId: z.number().int().positive(),
  title: z.string(),
  contentType: ImportContentType,
  volume: z.number().int(),
});
export type ImportExistingSeries = z.infer<typeof ImportExistingSeries>;

export const ImportMatchedItem = ImportScanItem.extend({
  best: ImportCandidate.nullable(),
  alternatives: z.array(ImportCandidate),
  existingSeries: ImportExistingSeries.nullable().optional(),
});
export type ImportMatchedItem = z.infer<typeof ImportMatchedItem>;

export const ImportScanResponse = z.object({ items: z.array(ImportMatchedItem) });
export type ImportScanResponse = z.infer<typeof ImportScanResponse>;

export const ImportAdoptResponse = z.object({
  imported: z.number().int(),
  seriesIds: z.array(z.number().int()),
  skipped: z.array(z.object({ path: z.string(), reason: z.string() })).default([]),
});
export type ImportAdoptResponse = z.infer<typeof ImportAdoptResponse>;

/** One row of the `POST /api/library/import` body. */
export interface ImportAdoptRow {
  item: ImportScanItem;
  match: ImportCandidate | null;
  existingSeries: ImportExistingSeries | null;
  monitor: boolean;
  qualityProfileId: number;
  groupId: number | null;
  structure: 'flat' | 'mirror';
  scanRoot?: string;
}
