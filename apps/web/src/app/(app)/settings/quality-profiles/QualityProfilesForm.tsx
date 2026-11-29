'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, SlidersHorizontal, Star, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Chips, Row, SettingsCard, StatusPill, TextIn, ToggleEnd } from '@/components/settings/ui';
import { apiFetch } from '@/lib/api-fetch';
import { errorMessage } from '@/lib/api-error';

export type ProfileView = {
  id: number;
  name: string;
  preferredGroups: string[];
  preferredLanguages: string[];
  minSizeMb: number | null;
  maxSizeMb: number | null;
  preferCompleteBatches: boolean;
  isDefault: boolean;
  seriesCount: number;
};

type Draft = {
  name: string;
  preferredGroups: string[];
  english: boolean;
  japanese: boolean;
  minSizeMb: string;
  maxSizeMb: string;
  preferCompleteBatches: boolean;
};

function toDraft(p: ProfileView): Draft {
  return {
    name: p.name,
    preferredGroups: p.preferredGroups,
    english: p.preferredLanguages.includes('en'),
    japanese: p.preferredLanguages.includes('jp'),
    minSizeMb: p.minSizeMb === null ? '' : String(p.minSizeMb),
    maxSizeMb: p.maxSizeMb === null ? '' : String(p.maxSizeMb),
    preferCompleteBatches: p.preferCompleteBatches,
  };
}

/** '' = no bound; otherwise a non-negative whole number of MiB. */
function parseSize(s: string): number | null | 'invalid' {
  const t = s.trim();
  if (t === '') return null;
  return /^\d+$/.test(t) ? Number(t) : 'invalid';
}

function validate(d: Draft): string | null {
  if (d.name.trim() === '') return 'Give the profile a name';
  if (!d.english && !d.japanese) return 'Pick at least one language';
  const min = parseSize(d.minSizeMb);
  const max = parseSize(d.maxSizeMb);
  if (min === 'invalid' || max === 'invalid') return 'Sizes are whole MiB, or empty for no limit';
  if (min !== null && max !== null && min > max) return 'The minimum size is above the maximum';
  return null;
}

function ProfileCard({ profile }: { profile: ProfileView }): React.JSX.Element {
  const router = useRouter();
  const initial = toDraft(profile);
  const [d, setD] = useState<Draft>(initial);
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(d) !== JSON.stringify(initial);
  const problem = validate(d);
  const patch = (p: Partial<Draft>): void => setD((x) => ({ ...x, ...p }));
  const idp = `qp-${profile.id}`;

  async function run(fn: () => Promise<Response>, ok: string, fallback: string): Promise<void> {
    setBusy(true);
    try {
      const r = await fn();
      if (!r.ok) {
        toast.error(await errorMessage(r, fallback));
        return;
      }
      toast.success(ok);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const save = (): Promise<void> =>
    run(
      () =>
        apiFetch(`/api/quality-profiles/${profile.id}`, {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            name: d.name.trim(),
            preferredGroups: d.preferredGroups,
            preferredLanguages: [...(d.english ? ['en'] : []), ...(d.japanese ? ['jp'] : [])],
            minSizeMb: parseSize(d.minSizeMb),
            maxSizeMb: parseSize(d.maxSizeMb),
            preferCompleteBatches: d.preferCompleteBatches,
          }),
        }),
      'Saved quality profile',
      'Save failed',
    );

  return (
    <SettingsCard
      title={profile.name}
      icon={SlidersHorizontal}
      desc={<span className="font-mono">{profile.seriesCount} series</span>}
      right={
        <>
          {profile.isDefault ? (
            <StatusPill tone="primary" icon={Star}>
              Default
            </StatusPill>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() =>
                void run(
                  () => apiFetch(`/api/quality-profiles/${profile.id}/default`, { method: 'POST' }),
                  `${profile.name} is now the default`,
                  'Could not change the default',
                )
              }
            >
              Make default
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={`Delete ${profile.name}`}
            disabled={busy}
            className="text-muted-foreground hover:text-destructive"
            onClick={() =>
              void run(
                () => apiFetch(`/api/quality-profiles/${profile.id}`, { method: 'DELETE' }),
                'Deleted quality profile',
                'Delete failed',
              )
            }
          >
            <Trash2 className="size-4" aria-hidden />
          </Button>
        </>
      }
    >
      <Row label="Name" htmlFor={`${idp}-name`}>
        <TextIn id={`${idp}-name`} value={d.name} onChange={(v) => patch({ name: v })} />
      </Row>
      <Row
        label="Preferred release groups"
        help="First is most preferred. A preferred group raises a release's score."
        stack
      >
        <Chips
          id={`${idp}-groups`}
          label="Preferred release groups"
          values={d.preferredGroups}
          onChange={(v) => patch({ preferredGroups: v })}
          placeholder="Add a group and press Enter"
          mono
        />
      </Row>
      <Row label="English releases" help="Releases in a language you do not prefer are rejected.">
        <ToggleEnd
          label="English releases"
          on={d.english}
          onChange={(v) => patch({ english: v })}
        />
      </Row>
      <Row label="Japanese (raw) releases">
        <ToggleEnd
          label="Japanese (raw) releases"
          on={d.japanese}
          onChange={(v) => patch({ japanese: v })}
        />
      </Row>
      <Row label="Minimum size" help="MiB. Empty for no limit." htmlFor={`${idp}-min`}>
        <TextIn
          id={`${idp}-min`}
          mono
          value={d.minSizeMb}
          onChange={(v) => patch({ minSizeMb: v })}
          placeholder="No limit"
        />
      </Row>
      <Row label="Maximum size" help="MiB. Empty for no limit." htmlFor={`${idp}-max`}>
        <TextIn
          id={`${idp}-max`}
          mono
          value={d.maxSizeMb}
          onChange={(v) => patch({ maxSizeMb: v })}
          placeholder="No limit"
        />
      </Row>
      <Row
        label="Prefer complete batches"
        help="A batch covering every missing volume gets the batch bonus from the scoring weights."
      >
        <ToggleEnd
          label="Prefer complete batches"
          on={d.preferCompleteBatches}
          onChange={(v) => patch({ preferCompleteBatches: v })}
        />
      </Row>
      {dirty && (
        <div className="flex flex-wrap items-center gap-3 px-5 py-3">
          <span className="min-w-0 flex-1 text-[13px] text-muted-foreground">
            {problem ?? 'Unsaved changes'}
          </span>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => setD(initial)}>
            Discard
          </Button>
          <Button type="button" disabled={busy || problem !== null} onClick={() => void save()}>
            Save
          </Button>
        </div>
      )}
    </SettingsCard>
  );
}

export function NewProfileButton(): React.JSX.Element {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function create(): Promise<void> {
    setBusy(true);
    try {
      const r = await apiFetch('/api/quality-profiles', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'New profile' }),
      });
      if (!r.ok) {
        toast.error(await errorMessage(r, 'Could not create the profile'));
        return;
      }
      toast.success('Created quality profile');
      router.refresh();
    } finally {
      setBusy(false);
    }
  }
  return (
    <Button type="button" disabled={busy} onClick={() => void create()}>
      <Plus className="size-4" aria-hidden /> New profile
    </Button>
  );
}

export function QualityProfilesForm({ profiles }: { profiles: ProfileView[] }): React.JSX.Element {
  return (
    <>
      {profiles.map((p) => (
        // Re-mount on server data change so the draft resets after a save.
        <ProfileCard key={`${p.id}:${JSON.stringify(p)}`} profile={p} />
      ))}
    </>
  );
}
