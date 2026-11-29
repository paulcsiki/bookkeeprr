import { z } from 'zod';

// Suwayomi sends some ints as numbers and 64-bit values as strings.
const looseNum = z.union([z.number(), z.string()]).transform((v) => Number(v));

export const AboutServerSchema = z.object({
  aboutServer: z.object({ name: z.string().optional(), version: z.string() }),
});

export const ServerSettingsSchema = z.object({
  settings: z.object({ downloadAsCbz: z.boolean() }),
});

export const SourcesSchema = z.object({
  sources: z.object({
    nodes: z.array(
      z.object({
        id: z.union([z.string(), z.number()]).transform(String),
        name: z.string().optional(),
        displayName: z.string(),
        lang: z.string(),
        contentWarning: z.string().nullable().optional(),
        supportsLatest: z.boolean().optional(),
      }),
    ),
  }),
});

const MangaFields = {
  id: z.number(),
  title: z.string(),
  url: z.string(),
  realUrl: z.string().nullable().optional(),
  thumbnailUrl: z.string().nullable().optional(),
  author: z.string().nullable().optional(),
  artist: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  genre: z
    .array(z.string())
    .nullable()
    .optional()
    .transform((g) => g ?? []),
  status: z.string().nullable().optional(),
};

export const FetchSourceMangaSchema = z.object({
  fetchSourceManga: z.object({
    hasNextPage: z.boolean().optional().default(false),
    mangas: z.array(z.object(MangaFields)),
  }),
});

export const MangaDetailSchema = z.object({
  fetchMangaAndChapters: z.object({
    manga: z
      .object({
        ...MangaFields,
        source: z
          .object({
            // 64-bit source ids only survive as strings; a number has already lost precision.
            id: z.string(),
            displayName: z.string(),
          })
          .nullable()
          .optional(),
      })
      .nullable(),
    chapters: z.array(z.object({ id: z.number() })),
  }),
});

export const FetchChaptersSchema = z.object({
  fetchMangaAndChapters: z.object({
    chapters: z.array(
      z.object({
        id: z.number(),
        name: z.string(),
        chapterNumber: z.number().nullable().optional(),
        scanlator: z.string().nullable().optional(),
        uploadDate: looseNum.nullable().optional(),
        sourceOrder: z.number(),
        isDownloaded: z.boolean(),
      }),
    ),
  }),
});

export const DownloadQueueSchema = z.object({
  downloadStatus: z.object({
    queue: z.array(
      z.object({
        progress: z.number(),
        state: z.string(),
        tries: z.number().nullable().optional(),
        chapter: z.object({ id: z.number() }),
      }),
    ),
  }),
});

export const ChaptersByIdsSchema = z.object({
  chapters: z.object({
    nodes: z.array(z.object({ id: z.number(), isDownloaded: z.boolean(), pageCount: z.number() })),
  }),
});

export const ChapterPagesSchema = z.object({
  fetchChapterPages: z.object({ pages: z.array(z.string()) }),
});

export const LoginSchema = z.object({
  login: z.object({ accessToken: z.string(), refreshToken: z.string() }),
});

export const RefreshSchema = z.object({
  refreshToken: z.object({ accessToken: z.string() }),
});
