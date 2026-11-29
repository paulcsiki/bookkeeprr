// The indexer edit form's state and its mapping to and from the server config
// (apps/web ... indexers/types.ts). Pure so it can be unit tested.

import type { ContentType } from '@/api/schemas';
import {
  parseIndexerConfig,
  type IndexerConfig,
  type IndexerContentType,
  type IndexerKind,
  type IndexerView,
  type NyaaCategory,
  type TorznabCaps,
} from '@/api/schemas';
import { parseIntInRange } from '@/lib/parse-int-range';

export const KIND_LABEL: Record<IndexerKind, string> = {
  nyaa: 'Nyaa',
  filelist: 'FileList',
  torznab: 'Torznab',
  mam: 'MAM',
};
export const KINDS: readonly IndexerKind[] = ['nyaa', 'torznab', 'filelist', 'mam'];

/** The server's content-type keys and the app's. */
const TO_KIT: Record<IndexerContentType, ContentType> = {
  manga: 'manga',
  comic: 'comic',
  light_novel: 'novel',
  ebook: 'ebook',
  audiobook: 'audio',
};
const FROM_KIT: Record<ContentType, IndexerContentType> = {
  manga: 'manga',
  comic: 'comic',
  novel: 'light_novel',
  ebook: 'ebook',
  audio: 'audiobook',
};
export const toKitType = (t: IndexerContentType): ContentType => TO_KIT[t];
export const fromKitType = (t: ContentType): IndexerContentType => FROM_KIT[t];

export const DEFAULT_QUERY = '{title} {extra}';
export const DEFAULT_POLL_SECONDS = 900;
export const MIN_POLL_MINUTES = 1;
export const MAX_POLL_MINUTES = 1440;
export const MAM_URL = 'https://www.myanonamouse.net';

/** Types a new indexer of this kind starts with (the design's defaults). */
export const DEFAULT_TYPES: Record<IndexerKind, IndexerContentType[]> = {
  nyaa: ['manga', 'comic'],
  mam: ['ebook', 'audiobook'],
  torznab: [],
  filelist: [],
};

/** Editable form state for all four kinds. Secrets stay '' = keep the stored one. */
export interface IndexerForm {
  kind: IndexerKind;
  name: string;
  baseUrl: string;
  queryTemplate: string;
  contentTypes: IndexerContentType[];
  pollMinutes: number;
  /** nyaa: '3_1' | '3_3'; filelist / mam: numeric id; torznab: csv of ids. */
  categories: Partial<Record<IndexerContentType, string>>;
  username: string;
  passkey: string;
  apiKey: string;
  mamId: string;
  proxyUrl: string;
  searchIn: string[];
  prowlarrIndexerId: number | undefined;
}

export function emptyForm(kind: IndexerKind = 'torznab'): IndexerForm {
  return {
    kind,
    name: '',
    baseUrl: kind === 'mam' ? MAM_URL : '',
    queryTemplate: kind === 'mam' ? '{title}' : DEFAULT_QUERY,
    contentTypes: [...DEFAULT_TYPES[kind]],
    pollMinutes: DEFAULT_POLL_SECONDS / 60,
    categories: {},
    username: '',
    passkey: '',
    apiKey: '',
    mamId: '',
    proxyUrl: '',
    searchIn: ['title'],
    prowlarrIndexerId: undefined,
  };
}

export function seedForm(indexer: IndexerView): IndexerForm {
  const cfg = parseIndexerConfig(indexer.configJson);
  const categories: IndexerForm['categories'] = {};
  for (const [ct, v] of Object.entries(cfg.categoryByContentType)) {
    categories[ct as IndexerContentType] = String(v);
  }
  return {
    ...emptyForm(cfg.kind),
    kind: cfg.kind,
    name: indexer.name,
    baseUrl: indexer.baseUrl,
    queryTemplate: cfg.queryTemplate,
    contentTypes: [...cfg.contentTypes],
    pollMinutes: Math.max(MIN_POLL_MINUTES, Math.round(cfg.pollIntervalSeconds / 60)),
    categories,
    username: cfg.kind === 'filelist' ? cfg.username : '',
    proxyUrl: cfg.kind === 'mam' ? cfg.proxyUrl : '',
    searchIn: cfg.kind === 'mam' ? [...cfg.searchIn] : ['title'],
    prowlarrIndexerId: cfg.kind === 'torznab' ? cfg.prowlarrIndexerId : undefined,
  };
}

/**
 * True for a Torznab row that Prowlarr's sync manages: its name and URL follow
 * Prowlarr; the admin's types, categories, query, interval and on/off are kept.
 */
export const isProwlarrManaged = (cfg: IndexerConfig): boolean =>
  cfg.kind === 'torznab' && cfg.prowlarrIndexerId !== undefined;

export function listKindLabel(indexer: IndexerView): string {
  try {
    return isProwlarrManaged(parseIndexerConfig(indexer.configJson))
      ? 'via Prowlarr'
      : KIND_LABEL[indexer.kind];
  } catch {
    return KIND_LABEL[indexer.kind];
  }
}

export function listTypes(indexer: IndexerView): ContentType[] {
  try {
    return parseIndexerConfig(indexer.configJson).contentTypes.map(toKitType);
  } catch {
    return [];
  }
}

/** Validation message for the form, or null when it can be saved. */
export function formProblem(form: IndexerForm, isEdit: boolean): string | null {
  if (form.name.trim() === '') return 'Name is required.';
  if (!isEdit && form.baseUrl.trim() === '') return 'URL is required.';
  // A blank secret means "keep the stored one" on edit, so only a new indexer needs one.
  if (!isEdit && form.kind === 'torznab' && form.apiKey.trim() === '') {
    return 'API key is required for a Torznab indexer.';
  }
  if (!isEdit && form.kind === 'mam' && form.mamId.trim() === '') {
    return 'The mam_id session is required for a MyAnonaMouse indexer.';
  }
  if (!Number.isInteger(form.pollMinutes) || form.pollMinutes < MIN_POLL_MINUTES) {
    return 'Check interval must be at least 1 minute.';
  }
  if (form.pollMinutes > MAX_POLL_MINUTES) return 'Check interval must be at most 1440 minutes.';
  return null;
}

/**
 * Build the typed config. Secrets are always sent as strings: '' is the
 * server's "keep the stored one" signal (omitting the field would fail its
 * schema).
 */
export function buildConfig(form: IndexerForm): IndexerConfig {
  const pollIntervalSeconds = form.pollMinutes * 60;
  const contentTypes = [...form.contentTypes];
  const base = { queryTemplate: form.queryTemplate, contentTypes, pollIntervalSeconds };

  if (form.kind === 'nyaa') {
    const categoryByContentType: Partial<Record<IndexerContentType, NyaaCategory>> = {};
    for (const ct of contentTypes) {
      categoryByContentType[ct] = form.categories[ct] === '3_3' ? '3_3' : '3_1';
    }
    return { kind: 'nyaa', ...base, categoryByContentType };
  }

  if (form.kind === 'filelist' || form.kind === 'mam') {
    const categoryByContentType: Partial<Record<IndexerContentType, number>> = {};
    for (const ct of contentTypes) {
      const r = parseIntInRange(form.categories[ct] ?? '', 0, Number.MAX_SAFE_INTEGER);
      if (r.ok) categoryByContentType[ct] = r.value;
    }
    if (form.kind === 'filelist') {
      return {
        kind: 'filelist',
        ...base,
        categoryByContentType,
        username: form.username,
        passkey: form.passkey.trim(),
      };
    }
    return {
      kind: 'mam',
      ...base,
      categoryByContentType,
      mamId: form.mamId.trim(),
      proxyUrl: form.proxyUrl.trim(),
      searchIn: form.searchIn,
    };
  }

  const categoryByContentType: Partial<Record<IndexerContentType, string>> = {};
  for (const ct of contentTypes) {
    const csv = (form.categories[ct] ?? '').trim();
    if (csv.length > 0) categoryByContentType[ct] = csv;
  }
  return {
    kind: 'torznab',
    ...base,
    categoryByContentType,
    apiKey: form.apiKey.trim(),
    ...(form.prowlarrIndexerId !== undefined ? { prowlarrIndexerId: form.prowlarrIndexerId } : {}),
  };
}

/** Flatten discovered caps (parents + subcategories) into selectable options. */
export function flattenCaps(caps: TorznabCaps | undefined): { id: string; label: string }[] {
  if (!caps) return [];
  return caps.categories.flatMap((c) => [
    { id: c.id, label: c.name },
    ...c.subcats.map((s) => ({ id: s.id, label: `${c.name} / ${s.name}` })),
  ]);
}

/** "manual only" for MAM (never polled), else "polled 4m ago" / "never polled". */
export function polledLabel(
  indexer: Pick<IndexerView, 'kind' | 'lastRssAt'>,
  ago: (iso: string) => string,
): string {
  if (indexer.kind === 'mam') return 'manual only';
  return indexer.lastRssAt ? `polled ${ago(indexer.lastRssAt)}` : 'never polled';
}
