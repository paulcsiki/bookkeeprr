'use client';

import { ChevronRight, Search } from 'lucide-react';
import { SettingsCard, StatusPill, Toggle, type PillTone } from '@/components/settings/ui';
import type { SearchProviders } from '@/server/db/settings/search-providers';
import { sendJson } from '../metadata/api';

type ProviderKey = keyof SearchProviders;
type TypeKey = 'manga' | 'comic' | 'novel' | 'ebook' | 'audio';

const TYPE_LABEL: Record<TypeKey, string> = {
  manga: 'Manga',
  comic: 'Comics',
  novel: 'Light novels',
  ebook: 'eBooks',
  audio: 'Audiobooks',
};

export const PROVIDERS: {
  key: ProviderKey;
  label: string;
  initials: string;
  types: TypeKey[];
  help: string;
  /** Card anchor holding this provider's key or URL. */
  configure?: string;
}[] = [
  {
    key: 'anilist',
    label: 'AniList',
    initials: 'AL',
    types: ['manga', 'novel'],
    help: 'Manga and light novels. No key needed.',
  },
  {
    key: 'mal',
    label: 'MyAnimeList',
    initials: 'MA',
    types: ['manga'],
    help: 'Manga cross-link and MAL-only titles. Needs a MyAnimeList client ID.',
    configure: 'mal',
  },
  {
    key: 'mangadex',
    label: 'MangaDex',
    initials: 'MD',
    types: ['manga'],
    help: 'Manga title completion and cross-linking. No key needed.',
  },
  {
    key: 'comicvine',
    label: 'ComicVine',
    initials: 'CV',
    types: ['comic'],
    help: 'Comic series, issues and covers. Needs a ComicVine API key.',
    configure: 'comicvine',
  },
  {
    key: 'openlibrary',
    label: 'OpenLibrary',
    initials: 'OL',
    types: ['ebook'],
    help: 'Ebooks. No key needed.',
  },
  {
    key: 'audnex',
    label: 'Audnex',
    initials: 'AX',
    types: ['audio'],
    help: 'Audiobooks. No key needed.',
  },
  {
    key: 'novelupdates',
    label: 'NovelUpdates',
    initials: 'NU',
    types: ['novel'],
    help: 'Web and Korean novels. Needs FlareSolverr.',
    configure: 'flaresolverr',
  },
];

/** Which saved keys/URLs the providers depend on. */
export type ProviderKeys = { mal: boolean; comicvine: boolean; flaresolverr: boolean };

export function providerStatus(
  key: ProviderKey,
  on: boolean,
  keys: ProviderKeys,
): { tone: PillTone; label: string } {
  if (!on) return { tone: 'muted', label: 'Off' };
  if (key === 'mal' && !keys.mal) return { tone: 'warn', label: 'Needs client ID' };
  if (key === 'comicvine' && !keys.comicvine) return { tone: 'warn', label: 'Needs key' };
  if (key === 'novelupdates' && !keys.flaresolverr) {
    return { tone: 'warn', label: 'Needs FlareSolverr' };
  }
  return { tone: 'ok', label: 'On' };
}

export function saveSearchProviders(providers: SearchProviders): Promise<void> {
  return sendJson('/api/settings/search-providers', 'PUT', providers);
}

/** Search provider list: one row per discovery source with its on/off switch. */
export function SearchProvidersCard({
  value,
  onChange,
  keys,
}: {
  value: SearchProviders;
  onChange: (next: SearchProviders) => void;
  keys: ProviderKeys;
}): React.JSX.Element {
  return (
    <SettingsCard
      id="search-providers"
      icon={Search}
      title="Search providers"
      desc="Turn discovery sources on or off. Disabled providers are skipped entirely when you search: no requests are sent and no results appear."
    >
      {PROVIDERS.map((p) => {
        const st = providerStatus(p.key, value[p.key], keys);
        return (
          <div key={p.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4">
            <span
              className="grid size-10 shrink-0 place-items-center rounded-xl border border-border bg-elevated font-display text-[13px] font-semibold"
              aria-hidden
            >
              {p.initials}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <label htmlFor={`provider-${p.key}`} className="text-[15px] font-semibold">
                  {p.label}
                </label>
                {p.types.map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 text-[12px] text-muted-foreground"
                  >
                    <span
                      className="size-2 rounded-[2px]"
                      style={{ background: `var(--color-${t})` }}
                      aria-hidden
                    />
                    {TYPE_LABEL[t]}
                  </span>
                ))}
              </div>
              <div className="mt-0.5 text-[13px] text-muted-foreground">{p.help}</div>
            </div>
            <StatusPill tone={st.tone}>{st.label}</StatusPill>
            {p.configure && (
              <a
                href={`#${p.configure}`}
                className="flex h-9 items-center gap-1 rounded-lg border border-border px-3 text-[13px] font-medium text-muted-foreground hover:text-foreground"
              >
                Configure <ChevronRight className="size-4" aria-hidden />
              </a>
            )}
            <Toggle
              id={`provider-${p.key}`}
              label={`Use ${p.label}`}
              on={value[p.key]}
              onChange={(v) => onChange({ ...value, [p.key]: v })}
            />
          </div>
        );
      })}
    </SettingsCard>
  );
}
