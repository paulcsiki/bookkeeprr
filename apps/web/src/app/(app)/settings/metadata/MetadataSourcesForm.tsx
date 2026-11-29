'use client';

import { useState } from 'react';
import { CircleCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Cards, PageHead, SaveBar, StatusPill, useDraft } from '@/components/settings/ui';
import type { SearchProviders } from '@/server/db/settings/search-providers';
import {
  PROVIDERS,
  SearchProvidersCard,
  providerStatus,
  saveSearchProviders,
} from '../search-providers/SearchProvidersForm';
import { ComicVineCard, saveComicVine } from '../comicvine/ComicVineForm';
import { GoogleBooksCard, saveGoogleBooks } from '../googlebooks/GoogleBooksForm';
import { MalCard, saveMal } from '../mal/MalConfigForm';
import { NytCard, saveNyt } from '../nyt/NytConfigForm';
import { FlaresolverrCard, saveFlaresolverr } from '../flaresolverr/FlaresolverrForm';
import { DiscoverCard, saveDiscover, type TrendingSource } from '../discover/DiscoverConfigForm';

type SecretKey = 'comicvine' | 'googlebooks' | 'mal' | 'nyt';

type Draft = {
  providers: SearchProviders;
  /** Typed secrets; '' keeps the stored value. */
  comicvine: string;
  googlebooks: string;
  mal: string;
  nyt: string;
  flaresolverr: string;
  trending: TrendingSource;
};

type Step = {
  label: string;
  changed: (v: Draft, base: Draft) => boolean;
  run: (v: Draft) => Promise<void>;
  /** The saved base after this step succeeds. */
  apply: (base: Draft, v: Draft) => Draft;
  /** The secret this step stores, if any. */
  secret?: SecretKey;
};

const secretStep = (
  key: SecretKey,
  label: string,
  save: (value: string) => Promise<void>,
): Step => ({
  label,
  changed: (v) => v[key].length > 0,
  run: (v) => save(v[key]),
  apply: (base) => ({ ...base, [key]: '' }),
  secret: key,
});

// Each source keeps its own endpoint; only the changed ones are sent, in this order.
const STEPS: Step[] = [
  {
    label: 'Search providers',
    changed: (v, b) => PROVIDERS.some((p) => v.providers[p.key] !== b.providers[p.key]),
    run: (v) => saveSearchProviders(v.providers),
    apply: (b, v) => ({ ...b, providers: v.providers }),
  },
  secretStep('comicvine', 'ComicVine', saveComicVine),
  secretStep('googlebooks', 'Google Books', saveGoogleBooks),
  secretStep('mal', 'MyAnimeList', saveMal),
  secretStep('nyt', 'New York Times', saveNyt),
  {
    label: 'FlareSolverr',
    changed: (v, b) => v.flaresolverr !== b.flaresolverr,
    run: (v) => saveFlaresolverr(v.flaresolverr),
    apply: (b, v) => ({ ...b, flaresolverr: v.flaresolverr }),
  },
  {
    label: 'Discover trending list',
    changed: (v, b) => v.trending !== b.trending,
    run: (v) => saveDiscover(v.trending),
    apply: (b, v) => ({ ...b, trending: v.trending }),
  },
];

/** Every metadata source, its key and the Discover trending source, under one save bar. */
export function MetadataSourcesForm({
  initial,
}: {
  initial: {
    providers: SearchProviders;
    stored: Record<SecretKey, boolean>;
    flaresolverrUrl: string;
    trending: TrendingSource;
  };
}): React.JSX.Element {
  const d = useDraft<Draft>({
    providers: initial.providers,
    comicvine: '',
    googlebooks: '',
    mal: '',
    nyt: '',
    flaresolverr: initial.flaresolverrUrl,
    trending: initial.trending,
  });
  const [stored, setStored] = useState(initial.stored);
  const [saving, setSaving] = useState(false);

  const keys = {
    mal: stored.mal,
    comicvine: stored.comicvine,
    flaresolverr: d.base.flaresolverr.trim().length > 0,
  };
  const attention = PROVIDERS.filter(
    (p) => providerStatus(p.key, d.base.providers[p.key], keys).tone === 'warn',
  ).length;

  async function save(): Promise<void> {
    const v = d.v;
    let base = d.base;
    // The draft left after a partial failure: saved secrets are cleared.
    let rest = v;
    const nextStored = { ...stored };
    setSaving(true);
    try {
      for (const step of STEPS) {
        if (!step.changed(v, base)) continue;
        try {
          await step.run(v);
        } catch (e) {
          toast.error(`${step.label}: ${e instanceof Error ? e.message : 'Save failed'}`);
          // Keep what did save; the failed and remaining edits stay in the draft.
          d.commit(base);
          d.set(rest);
          setStored(nextStored);
          return;
        }
        if (step.secret) {
          nextStored[step.secret] = true;
          rest = { ...rest, [step.secret]: '' };
        }
        base = step.apply(base, v);
      }
      d.commit(base);
      setStored(nextStored);
      toast.success('Saved');
    } finally {
      setSaving(false);
    }
  }

  const setSecret = (k: SecretKey) => (value: string) => d.patch({ [k]: value });

  return (
    <>
      <PageHead
        title="Metadata sources"
        desc="Where titles, covers and details come from. Turn sources off to skip them, and add keys where a source needs one."
        actions={
          attention > 0 ? (
            <StatusPill tone="warn">{attention} need attention</StatusPill>
          ) : (
            <StatusPill tone="ok" icon={CircleCheck}>
              All ready
            </StatusPill>
          )
        }
      />
      <Cards>
        <SearchProvidersCard
          value={d.v.providers}
          onChange={(providers) => d.patch({ providers })}
          keys={keys}
        />
        <ComicVineCard
          stored={stored.comicvine}
          value={d.v.comicvine}
          onChange={setSecret('comicvine')}
        />
        <MalCard stored={stored.mal} value={d.v.mal} onChange={setSecret('mal')} />
        <GoogleBooksCard
          stored={stored.googlebooks}
          value={d.v.googlebooks}
          onChange={setSecret('googlebooks')}
        />
        <NytCard stored={stored.nyt} value={d.v.nyt} onChange={setSecret('nyt')} />
        <FlaresolverrCard
          savedUrl={d.base.flaresolverr}
          value={d.v.flaresolverr}
          onChange={(flaresolverr) => d.patch({ flaresolverr })}
        />
        <DiscoverCard
          value={d.v.trending}
          onChange={(trending) => d.patch({ trending })}
          malConfigured={stored.mal}
        />
      </Cards>
      <SaveBar dirty={d.dirty} saving={saving} onDiscard={d.reset} onSave={() => void save()} />
    </>
  );
}
