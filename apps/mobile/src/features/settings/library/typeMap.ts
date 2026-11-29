import type { ContentType } from '@/api/schemas';
import type { ContentTypeEnum } from '@/api/schemas/library';

/**
 * The server names two content types differently from the kit chips and
 * pills (`light_novel` / `audiobook` against `novel` / `audio`). Settings
 * forms hold the server vocabulary and map at the edge, here.
 */
export type ServerType = ContentTypeEnum;

export const SERVER_TYPES: readonly ServerType[] = [
  'manga',
  'comic',
  'light_novel',
  'ebook',
  'audiobook',
];

const TO_KIT: Record<ServerType, ContentType> = {
  manga: 'manga',
  comic: 'comic',
  light_novel: 'novel',
  ebook: 'ebook',
  audiobook: 'audio',
};

const TO_SERVER: Record<ContentType, ServerType> = {
  manga: 'manga',
  comic: 'comic',
  novel: 'light_novel',
  ebook: 'ebook',
  audio: 'audiobook',
};

export const toKitType = (t: ServerType): ContentType => TO_KIT[t];
export const toServerType = (t: ContentType): ServerType => TO_SERVER[t];

export function toKitSet(types: readonly ServerType[]): Set<ContentType> {
  return new Set(types.map(toKitType));
}

/** Kit selection back to the server list, in the canonical order. */
export function toServerList(types: ReadonlySet<ContentType>): ServerType[] {
  return SERVER_TYPES.filter((s) => types.has(TO_KIT[s]));
}

/** What the library folder and download category fall back to when left blank. */
export const DEFAULT_ROOT: Record<ServerType, string> = {
  manga: '/media/comics',
  comic: '/media/comics',
  light_novel: '/media/books',
  ebook: '/media/books',
  audiobook: '/media/audiobooks',
};
export const DEFAULT_CATEGORY: Record<ServerType, string> = {
  manga: 'bookkeeprr-manga',
  comic: 'bookkeeprr-comic',
  light_novel: 'bookkeeprr-light_novel',
  ebook: 'bookkeeprr-ebook',
  audiobook: 'bookkeeprr-audiobook',
};
