'use client';

import { addedDescription } from '@/components/add/add-toast-copy';
import { LibraryDestination } from '@/components/add/LibraryDestination';
import type { AddMonitoring } from '@/components/add/add-toast-copy';
import { MonitoringSelect } from '@/components/add/MonitoringSelect';
import { pickDefaultProfile } from '@/components/add/default-profile';
import { throwIfSeriesExists, toastAddError } from '@/components/add/series-exists';
import { count } from '@bookkeeprr/logic';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { apiFetch } from '@/lib/api-fetch';
import {
  useSuwayomiCreateReport,
  type CreateLinkOutcome,
  type SuwayomiAddContext,
} from '@/components/suwayomi/add-context';

type ComicSearchHit = {
  comicvineId: number;
  name: string;
  publisher: string | null;
  startYear: number | null;
  issueCount: number | null;
  coverUrl: string | null;
  description: string | null;
};

type QualityProfile = { id: number; name: string; isDefault?: boolean };

type Props = {
  hit: ComicSearchHit;
  onClose: () => void;
  /** "Add into" library group selection — null/omitted means Library root. */
  groupId?: number | null;
  /** Adding a Suwayomi manga as a comic: link it on create. */
  suwayomi?: SuwayomiAddContext;
  /** Called once the series is created (before any Suwayomi link step settles). */
  onAdded?: (seriesId?: number) => void;
};

export function ComicAddSheet({
  hit,
  onClose,
  groupId = null,
  suwayomi,
  onAdded,
}: Props): React.JSX.Element {
  const router = useRouter();
  const suwayomiReport = useSuwayomiCreateReport(suwayomi?.link);
  const [qpId, setQpId] = useState<number | null>(null);
  const [monitoring, setMonitoring] = useState<AddMonitoring>('all');

  const { data: profiles } = useQuery<QualityProfile[]>({
    queryKey: ['quality-profiles'],
    queryFn: async (): Promise<QualityProfile[]> => {
      const r = await apiFetch('/api/quality-profiles');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return (await r.json()) as QualityProfile[];
    },
  });

  const defaultQpId = pickDefaultProfile(profiles)?.id ?? null;
  const effectiveQpId = qpId ?? defaultQpId;

  const addMutation = useMutation({
    mutationFn: async () => {
      if (effectiveQpId === null) throw new Error('no quality profile available');
      const body = {
        contentType: 'comic' as const,
        comicvineId: hit.comicvineId,
        publisher: hit.publisher ?? undefined,
        startYear: hit.startYear ?? undefined,
        titleEnglish: hit.name,
        coverUrl: hit.coverUrl ?? undefined,
        description: hit.description ?? undefined,
        qualityProfileId: effectiveQpId,
        monitoring,
        ...(groupId != null ? { groupId } : {}),
        ...(suwayomi ? { suwayomiLink: suwayomi.link } : {}),
      };
      const r = await apiFetch('/api/series', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      await throwIfSeriesExists(r);
      const respBody = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error((respBody as { error?: string }).error ?? `HTTP ${r.status}`);
      return respBody as {
        id: number;
        titleEnglish?: string | null;
        suwayomiLink?: CreateLinkOutcome;
      };
    },
    onSuccess: (data) => {
      onAdded?.(data.id);
      const finish = (): void => {
        onClose();
        router.push(`/library/${data.id}`);
      };
      if (suwayomi) {
        // Finishes once the link is settled (it may ask for the granularity first).
        suwayomiReport.report(data.id, data.titleEnglish ?? hit.name, data.suwayomiLink, finish);
        return;
      }
      toast.success(`Added "${hit.name}"`, {
        description: addedDescription('comic', monitoring),
      });
      finish();
    },
    onError: (e: Error) =>
      toastAddError(e, hit.name, (id) => {
        onClose();
        router.push(`/library/${id}`);
      }),
  });

  return (
    <>
      <Sheet open={!suwayomiReport.asking} onOpenChange={(o) => !o && onClose()}>
        <SheetContent className="space-y-4">
          <SheetHeader>
            <SheetTitle>{hit.name}</SheetTitle>
          </SheetHeader>
          <div className="text-sm text-muted-foreground">
            {hit.publisher ?? '—'}
            {hit.startYear ? ` · ${hit.startYear}` : ''}
            {hit.issueCount != null ? ` · ${count(hit.issueCount, 'issue')}` : ''}
          </div>
          <MonitoringSelect value={monitoring} onChange={setMonitoring} />
          <div className="space-y-2">
            <Label htmlFor="qp">Quality profile</Label>
            <Select
              value={effectiveQpId != null ? String(effectiveQpId) : ''}
              onValueChange={(v) => setQpId(parseInt(v, 10))}
            >
              <SelectTrigger id="qp">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(profiles ?? []).map((p) => (
                  <SelectItem key={p.id} value={String(p.id)}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <LibraryDestination contentType="comic" />
          <div className="flex gap-2 justify-end pt-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              onClick={() => addMutation.mutate()}
              disabled={addMutation.isPending || effectiveQpId === null}
            >
              {addMutation.isPending ? 'Adding…' : 'Add to library'}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
      {suwayomiReport.dialog}
    </>
  );
}
