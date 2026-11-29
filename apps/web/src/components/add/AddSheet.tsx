'use client';

import { addedDescription } from '@/components/add/add-toast-copy';
import { LibraryDestination } from '@/components/add/LibraryDestination';
import { MonitoringSelect } from '@/components/add/MonitoringSelect';
import { pickDefaultProfile } from '@/components/add/default-profile';
import { throwIfSeriesExists, toastAddError } from '@/components/add/series-exists';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';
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
import type { MangaSheetHit } from './result-adapter';
import { apiFetch } from '@/lib/api-fetch';
import {
  useSuwayomiCreateReport,
  type CreateLinkOutcome,
  type SuwayomiAddContext,
} from '@/components/suwayomi/add-context';

const FormSchema = z.object({
  monitoring: z.enum(['none', 'all', 'future', 'missing']),
  granularity: z.enum(['volume', 'chapter']),
  // `z.number()` (not `z.coerce.number()`) — the Select onChange converts
  // string→number before setValue, so the form value is always a number.
  // Zod 4 changed coerce.number()'s Input type to `unknown`, which breaks
  // the @hookform/resolvers/zod Resolver inference.
  qualityProfileId: z.number().int().positive(),
});

type FormValues = z.infer<typeof FormSchema>;

type QualityProfile = { id: number; name: string; isDefault?: boolean };

type Props = {
  hit: MangaSheetHit | null;
  onClose: () => void;
  /** "Add into" library group selection — null/omitted means Library root. */
  groupId?: number | null;
  /** Adding a Suwayomi manga: link it on create and default to chapters. */
  suwayomi?: SuwayomiAddContext;
  /** Called once the series is created (before any Suwayomi link step settles). */
  onAdded?: (seriesId?: number) => void;
  /** Runs before the toast's "View series" navigates, e.g. to close the Add dialog. */
  onNavigate?: () => void;
};

export function AddSheet({
  hit,
  onClose,
  groupId = null,
  suwayomi,
  onAdded,
  onNavigate,
}: Props): React.JSX.Element {
  const qc = useQueryClient();
  const router = useRouter();
  const suwayomiReport = useSuwayomiCreateReport(suwayomi?.link);
  // Suwayomi serves chapters, so a series added from it starts on chapters.
  const defaultGranularity: FormValues['granularity'] = suwayomi ? 'chapter' : 'volume';
  // A no-match Suwayomi add carries no provider ids; seed its synopsis from the source.
  const fallbackDescription =
    suwayomi && hit?.anilistId == null && hit?.malId == null ? suwayomi.fallback.description : null;
  const profilesQuery = useQuery<QualityProfile[]>({
    queryKey: ['quality-profiles'],
    queryFn: async () => {
      const res = await apiFetch('/api/quality-profiles');
      if (!res.ok) throw new Error('failed to load quality profiles');
      return res.json();
    },
  });
  const defaultProfileId = pickDefaultProfile(profilesQuery.data)?.id ?? 1;

  const form = useForm<FormValues>({
    resolver: zodResolver(FormSchema),
    defaultValues: {
      monitoring: 'all',
      granularity: defaultGranularity,
      qualityProfileId: defaultProfileId,
    },
  });

  useEffect(() => {
    if (hit) {
      form.reset({
        monitoring: 'all',
        granularity: defaultGranularity,
        qualityProfileId: defaultProfileId,
      });
    }
  }, [hit, defaultProfileId, defaultGranularity, form]);

  const addMutation = useMutation({
    mutationFn: async (values: FormValues) => {
      if (!hit) throw new Error('no series selected');
      const res = await apiFetch('/api/series', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contentType: 'manga',
          // AniList-only / cross-linked send anilistId; MAL-only omit it (and
          // send malId) so the server routes to mal_hydrate. Never send 0.
          ...(hit.anilistId != null ? { anilistId: hit.anilistId } : {}),
          ...(hit.malId != null ? { malId: hit.malId } : {}),
          ...(hit.mangadexId != null ? { mangadexId: hit.mangadexId } : {}),
          status: hit.status,
          titleEnglish: hit.titleEnglish,
          titleRomaji: hit.titleRomaji,
          titleNative: hit.titleNative,
          coverUrl: hit.coverUrl,
          monitoring: values.monitoring,
          granularity: values.granularity,
          qualityProfileId: values.qualityProfileId,
          ...(groupId != null ? { groupId } : {}),
          ...(fallbackDescription ? { description: fallbackDescription } : {}),
          ...(suwayomi ? { suwayomiLink: suwayomi.link } : {}),
        }),
      });
      await throwIfSeriesExists(res);
      if (!res.ok) throw new Error(`failed to add (${res.status})`);
      return res.json();
    },
    onSuccess: (
      data: {
        id: number;
        titleEnglish?: string | null;
        titleRomaji?: string | null;
        suwayomiLink?: CreateLinkOutcome;
      },
      values: FormValues,
    ) => {
      const title = data.titleEnglish ?? data.titleRomaji ?? 'series';
      qc.invalidateQueries({ queryKey: ['series', 'list'] });
      onAdded?.(data.id);
      if (suwayomi) {
        // Closes once the link is settled (it may ask for the granularity first).
        suwayomiReport.report(data.id, title, data.suwayomiLink, onClose);
        return;
      }
      toast.success('Added "' + title + '"', {
        description: addedDescription('manga', values.monitoring),
        action: {
          label: 'View series',
          onClick: () => {
            onNavigate?.();
            router.push('/library/' + data.id);
          },
        },
      });
      onClose();
    },
    onError: (err: Error) => {
      toastAddError(err, hit?.titleEnglish ?? hit?.titleRomaji ?? 'This series', (id) => {
        onClose();
        onNavigate?.();
        router.push('/library/' + id);
      });
    },
  });

  return (
    <>
      <Sheet
        open={hit !== null && !suwayomiReport.asking}
        onOpenChange={(open) => !open && onClose()}
      >
        <SheetContent>
          <SheetHeader>
            <SheetTitle>{hit ? `Add ${hit.titleEnglish ?? hit.titleRomaji}` : ''}</SheetTitle>
          </SheetHeader>
          <form
            className="space-y-4 mt-4"
            onSubmit={form.handleSubmit((v) => addMutation.mutate(v))}
          >
            <MonitoringSelect
              value={form.watch('monitoring')}
              onChange={(v) => form.setValue('monitoring', v)}
            />
            <div className="space-y-2">
              <Label>Granularity</Label>
              <Select
                value={form.watch('granularity')}
                onValueChange={(v) => form.setValue('granularity', v as FormValues['granularity'])}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="volume">Volume</SelectItem>
                  <SelectItem value="chapter">Chapter</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Quality profile</Label>
              <Select
                value={String(form.watch('qualityProfileId'))}
                onValueChange={(v) => form.setValue('qualityProfileId', Number(v))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(profilesQuery.data ?? []).map((p) => (
                    <SelectItem key={p.id} value={String(p.id)}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <LibraryDestination contentType="manga" />
            <Button type="submit" disabled={addMutation.isPending}>
              {addMutation.isPending ? 'Adding…' : 'Add'}
            </Button>
          </form>
        </SheetContent>
      </Sheet>
      {suwayomiReport.dialog}
    </>
  );
}
