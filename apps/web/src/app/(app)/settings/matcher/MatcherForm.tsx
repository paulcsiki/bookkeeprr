'use client';

import { cn } from '@/lib/utils';
import { useState } from 'react';
import Link from 'next/link';
import { Scale, ShieldOff } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Chips,
  NumIn,
  Row,
  SaveBar,
  SettingsCard,
  ToggleEnd,
  useDraft,
} from '@/components/settings/ui';
import { apiFetch } from '@/lib/api-fetch';
import type { ScoringWeights, AdultFilter } from '@/server/db/settings/matcher';

export type MatcherInitial = {
  weights: ScoringWeights;
  adultFilter: AdultFilter;
};

type Section = 'weights' | 'adult-filter';

type WeightKey = keyof ScoringWeights;

/** One scoring row: key, input id (kept stable for e2e), label, help, bounds. */
const WEIGHT_ROWS: {
  key: WeightKey;
  id: string;
  label: string;
  help: string;
  min: number;
  max: number;
}[] = [
  {
    key: 'groupTopWeight',
    id: 'mw-group-top',
    label: 'Preferred group bonus',
    help: 'Points for your top-ranked release group.',
    min: 0,
    max: 1000,
  },
  {
    key: 'groupStepDown',
    id: 'mw-group-step',
    label: 'Drop per group rank',
    help: 'Each lower-ranked group gets this much less.',
    min: 0,
    max: 100,
  },
  {
    key: 'batchBonus',
    id: 'mw-batch',
    label: 'Complete batch bonus',
    help: 'Packs that cover a whole range.',
    min: 0,
    max: 1000,
  },
  {
    key: 'seederMultiplier',
    id: 'mw-seeders',
    label: 'Seeder weight',
    help: 'Multiplies the log of the seeder count.',
    min: 0,
    max: 100,
  },
  {
    key: 'trustedBonus',
    id: 'mw-trusted',
    label: 'Trusted uploader bonus',
    help: 'The indexer flags the uploader as trusted.',
    min: 0,
    max: 1000,
  },
  {
    key: 'remakePenalty',
    id: 'mw-remake',
    label: 'Remake penalty',
    help: 'Must be 0 or negative.',
    min: -1000,
    max: 0,
  },
  {
    key: 'minSeeders',
    id: 'mw-min-seeders',
    label: 'Minimum seeders to grab',
    help: 'Releases with fewer seeders are skipped, since a dead torrent never completes. 0 turns this off.',
    min: 0,
    max: 10000,
  },
];

/** Splits pasted comma-separated ids into separate chips, trimmed and de-duplicated. */
export function splitCategories(values: string[]): string[] {
  const out: string[] = [];
  for (const raw of values) {
    for (const part of raw.split(',')) {
      const t = part.trim();
      if (t.length > 0 && !out.includes(t)) out.push(t);
    }
  }
  return out;
}

/**
 * "Scoring" and "Adult content" cards on the Release matching page. Each card
 * saves through its own endpoint; one save bar covers both and only PATCHes
 * the sections that changed.
 */
export function MatcherForm({
  initial,
  defaults,
}: {
  initial: MatcherInitial;
  /** Server defaults for the scoring weights; enables "Reset to defaults". */
  defaults?: ScoringWeights;
}): React.JSX.Element {
  const weights = useDraft<ScoringWeights>(initial.weights);
  const adult = useDraft<AdultFilter>(initial.adultFilter);
  const [saving, setSaving] = useState(false);

  const dirty = weights.dirty || adult.dirty;

  /** PATCHes one section; returns the saved config, or null on failure (already toasted). */
  async function saveSection<T>(section: Section, body: T): Promise<T | null> {
    try {
      const r = await apiFetch(`/api/settings/matcher/${section}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!r.ok) {
        const text = await r.text();
        toast.error(`Save failed (${r.status}): ${text}`);
        return null;
      }
      const data = (await r.json()) as {
        config: T;
        autoReplayEnqueued?: { runId: number } | { error: string };
      };
      toast.success(`Saved ${section.replace('-', ' ')} settings`);
      if (data.autoReplayEnqueued && 'runId' in data.autoReplayEnqueued) {
        const runId = data.autoReplayEnqueued.runId;
        toast.info(
          <span>
            Replay started.{' '}
            <Link href={`/settings/matcher/replays/${runId}`} className="underline">
              View results
            </Link>
          </span>,
        );
      } else if (data.autoReplayEnqueued && 'error' in data.autoReplayEnqueued) {
        toast.error(`Auto-replay couldn't start: ${data.autoReplayEnqueued.error}`);
      }
      return data.config;
    } catch (err) {
      toast.error(`Save failed: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }

  async function save(): Promise<void> {
    setSaving(true);
    try {
      if (weights.dirty) {
        const next = await saveSection<ScoringWeights>('weights', weights.v);
        if (next) weights.commit(next);
      }
      if (adult.dirty) {
        const next = await saveSection<AdultFilter>('adult-filter', {
          enabled: adult.v.enabled,
          blockedCategories: adult.v.blockedCategories,
        });
        if (next) adult.commit(next);
      }
    } finally {
      setSaving(false);
    }
  }

  function discard(): void {
    weights.reset();
    adult.reset();
  }

  const atDefaults =
    defaults !== undefined && JSON.stringify(weights.v) === JSON.stringify(defaults);

  return (
    <>
      <SettingsCard
        title="Scoring"
        desc="Points added to each release; the highest score wins. The seeder floor is applied before grabbing."
        icon={Scale}
        right={
          defaults ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={atDefaults}
              onClick={() => weights.set(defaults)}
            >
              Reset to defaults
            </Button>
          ) : undefined
        }
      >
        {WEIGHT_ROWS.map((w) => (
          <Row key={w.key} label={w.label} help={w.help} htmlFor={w.id}>
            <NumIn
              id={w.id}
              label={w.label}
              value={weights.v[w.key]}
              min={w.min}
              max={w.max}
              onChange={(v) => weights.patch({ [w.key]: v } as Partial<ScoringWeights>)}
            />
          </Row>
        ))}
      </SettingsCard>

      <SettingsCard title="Adult content" icon={ShieldOff}>
        <Row
          label="Skip adult releases"
          htmlFor="mw-adult-enabled"
          help="Releases whose indexer category is in the blocklist are never matched."
        >
          <ToggleEnd
            id="mw-adult-enabled"
            label="Skip adult releases"
            on={adult.v.enabled}
            onChange={(v) => adult.patch({ enabled: v })}
          />
        </Row>
        <Row
          label="Blocked categories"
          htmlFor="mw-blocked"
          help={
            adult.v.enabled
              ? 'Indexer category ids. The defaults block the nyaa adult categories.'
              : 'Used only while Skip adult releases is on. Indexer category ids; the defaults block the nyaa adult categories.'
          }
          stack
        >
          <div
            data-dimmed={adult.v.enabled ? undefined : 'true'}
            className={cn(!adult.v.enabled && 'opacity-50')}
          >
            <Chips
              id="mw-blocked"
              label="Blocked categories"
              mono
              values={adult.v.blockedCategories}
              onChange={(v) => adult.patch({ blockedCategories: splitCategories(v) })}
              placeholder="Type a category id and press Enter"
            />
          </div>
        </Row>
      </SettingsCard>

      <SaveBar dirty={dirty} onDiscard={discard} onSave={() => void save()} saving={saving} />
    </>
  );
}
