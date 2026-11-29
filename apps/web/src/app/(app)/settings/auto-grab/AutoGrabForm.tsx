'use client';

import { useState } from 'react';
import Link from 'next/link';
import { FlaskConical, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { NumIn, SaveBar, SettingsCard, Row, ToggleEnd, useDraft } from '@/components/settings/ui';
import { apiFetch } from '@/lib/api-fetch';
import type { AutoGrabConfig } from '@/server/db/settings/auto-grab';

/** "Automatic grabbing" card on the Release matching page. */
export function AutoGrabForm({ initial }: { initial: AutoGrabConfig }): React.JSX.Element {
  const d = useDraft<AutoGrabConfig>(initial);
  const [saving, setSaving] = useState(false);

  async function save(): Promise<void> {
    setSaving(true);
    try {
      const r = await apiFetch('/api/settings/auto-grab', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(d.v),
      });
      if (!r.ok) {
        const text = await r.text();
        toast.error(`Save failed (${r.status}): ${text}`);
        return;
      }
      const data = (await r.json()) as { config: AutoGrabConfig };
      d.commit(data.config);
      toast.success('Saved auto-grab settings');
    } catch (err) {
      toast.error(`Save failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <SettingsCard title="Automatic grabbing" icon={Zap}>
        <Row
          label="Dry run"
          htmlFor="ag-dryrun"
          help={
            <>
              Log what would be grabbed to the{' '}
              <Link href="/settings/audit" className="underline underline-offset-2">
                Audit log
              </Link>{' '}
              (action <code className="font-mono">auto_grab.dry_run_decision</code>) without sending
              anything to the torrent client. Handy while tuning the weights below.
            </>
          }
        >
          <ToggleEnd
            id="ag-dryrun"
            label="Dry run"
            on={d.v.dryRun}
            onChange={(v) => d.patch({ dryRun: v })}
          />
        </Row>
        <Row
          label="Stalled download timeout"
          htmlFor="ag-stall"
          help="A torrent that makes no progress for this long is failed and removed from the torrent client. Its downloaded data is kept. A release that stalls twice is never grabbed again."
        >
          <NumIn
            id="ag-stall"
            label="Stalled download timeout"
            unit="min"
            min={5}
            max={1440}
            value={d.v.stallTimeoutMinutes}
            onChange={(v) => d.patch({ stallTimeoutMinutes: v })}
          />
        </Row>
        {d.v.dryRun && (
          <div className="flex items-center gap-2 px-5 py-3 text-[13px] text-warn">
            <FlaskConical className="size-4 shrink-0" aria-hidden /> Dry run is on. Nothing will be
            downloaded automatically.
          </div>
        )}
      </SettingsCard>
      <SaveBar dirty={d.dirty} onDiscard={d.reset} onSave={() => void save()} saving={saving} />
    </>
  );
}
