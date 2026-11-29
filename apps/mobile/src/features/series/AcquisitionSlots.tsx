// Future-monitoring banner and series-targeting strip shared by the Volumes
// and Chapters tabs. Both live in fixed-height slots so the content below
// never moves when they appear or disappear.
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { BellOff } from 'lucide-react-native';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from '@/components/kit';
import { ApiError } from '@/api/client';
import { useUpdateSeries } from '@/api/hooks/useSeriesDetail';
import type { SeriesAcquisition } from '@/api/schemas';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';

const BANNER_H = 64;
// Admins get "Monitor all" on its own row under a full-width sentence (up to
// three lines), so the copy is never cut off on a phone.
const BANNER_ADMIN_H = 118;
const bannerHeight = (admin: boolean) => (admin ? BANNER_ADMIN_H : BANNER_H);
const STRIP_H = 40;

function serverMessage(err: unknown): string {
  if (err instanceof ApiError) {
    const b = err.body as { error?: unknown; message?: unknown } | null;
    if (b && typeof b.error === 'string') return b.error;
    if (b && typeof b.message === 'string') return b.message;
    return `HTTP ${err.status}`;
  }
  return err instanceof Error ? err.message : String(err);
}

/**
 * Slot rule: the banner slot is reserved from the first render when monitoring
 * is future and something is not on disk, then latched once the banner has
 * shown. The strip slot is latched once seen.
 */
export function useAcquisitionSlots(input: {
  acquisition: SeriesAcquisition | undefined;
  kind: 'volume' | 'chapter';
  monitoring: string | undefined;
  hasNotOnDisk: boolean;
}) {
  const { acquisition, kind, monitoring, hasNotOnDisk } = input;
  const backlog =
    acquisition?.monitoring === 'future'
      ? acquisition.units.filter((u) => u.kind === kind && u.state === 'unmonitored').length
      : 0;
  const showBanner = backlog > 0;
  const [bannerSlot, setBannerSlot] = useState(() => monitoring === 'future' && hasNotOnDisk);
  useEffect(() => {
    if (showBanner) setBannerSlot(true);
  }, [showBanner]);
  const seriesDownloads =
    acquisition?.unitTargeting === 'series' ? (acquisition.seriesDownloads ?? 0) : 0;
  const [stripSeen, setStripSeen] = useState(false);
  useEffect(() => {
    if (seriesDownloads > 0) setStripSeen(true);
  }, [seriesDownloads]);
  return {
    backlog,
    showBanner,
    bannerSlot: bannerSlot || showBanner,
    seriesDownloads,
    stripSlot: seriesDownloads > 0 || stripSeen,
  };
}

function Banner({
  seriesId,
  count,
  one,
  many,
  admin,
}: {
  seriesId: number;
  count: number;
  one: string;
  many: string;
  admin: boolean;
}) {
  const t = useTokens();
  const qc = useQueryClient();
  const update = useUpdateSeries(seriesId);
  const [busy, setBusy] = useState(false);
  const monitorAll = () => {
    if (busy) return;
    setBusy(true);
    update.mutate(
      { monitoring: 'all' },
      {
        // Stay busy after success: the banner unmounts when fresh data lands.
        // If the refresh fails (or still says "future") the banner stays, so
        // stop the spinner rather than spin forever.
        onSuccess: () => {
          const acqKey = ['series', seriesId, 'acquisition'];
          void Promise.all([
            qc.invalidateQueries({ queryKey: acqKey }),
            qc.invalidateQueries({ queryKey: ['series', seriesId], exact: true }),
          ]).finally(() => {
            const st = qc.getQueryState<SeriesAcquisition>(acqKey);
            if (st?.status === 'error' || (st?.data && st.data.monitoring !== 'all')) {
              setBusy(false);
            }
          });
        },
        onError: (err: unknown) => {
          setBusy(false);
          toast({ message: 'Could not change monitoring', sub: serverMessage(err), tone: 'err' });
        },
      },
    );
  };
  const message = `Only new ${many} are watched. ${count} earlier ${count === 1 ? one : many} ${count === 1 ? 'is' : 'are'} not monitored.`;
  return (
    <View
      testID="future-banner"
      style={{
        height: bannerHeight(admin),
        justifyContent: 'center',
        gap: 8,
        paddingHorizontal: 16,
        paddingVertical: 10,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.surface,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <BellOff size={16} color={t.textMuted} />
        <Text
          numberOfLines={admin ? 3 : 2}
          style={{
            flex: 1,
            fontFamily: fonts.sans.regular,
            fontSize: 13.5,
            lineHeight: 18,
            color: t.text,
          }}
        >
          {message}
        </Text>
      </View>
      {admin ? (
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
          <Pressable
            testID="btn-monitor-all"
            accessibilityRole="button"
            accessibilityState={{ disabled: busy, busy }}
            disabled={busy}
            onPress={monitorAll}
            hitSlop={{ top: 4, bottom: 4 }}
            style={{
              height: 36,
              paddingHorizontal: 12,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              borderRadius: 8,
              backgroundColor: t.primary,
              opacity: busy ? 0.7 : 1,
            }}
          >
            {busy ? <ActivityIndicator testID="monitor-all-spinner" color={t.primaryFg} /> : null}
            <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 13.5, color: t.primaryFg }}>
              Monitor all
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

export function AcquisitionSlots({
  acquisition,
  kind,
  seriesId,
  monitoring,
  hasNotOnDisk,
  one,
  many,
  admin,
  onOpenActivity,
}: {
  acquisition: SeriesAcquisition | undefined;
  kind: 'volume' | 'chapter';
  seriesId: number;
  /** Series monitoring from the detail response. */
  monitoring: string | undefined;
  /** Something is released but not on disk (from the detail response). */
  hasNotOnDisk: boolean;
  /** Lower-case singular and plural unit nouns. */
  one: string;
  many: string;
  admin: boolean;
  onOpenActivity?: (() => void) | undefined;
}) {
  const t = useTokens();
  const slots = useAcquisitionSlots({ acquisition, kind, monitoring, hasNotOnDisk });
  if (!slots.bannerSlot && !slots.stripSlot) return null;
  return (
    <>
      {slots.bannerSlot ? (
        <View testID="future-banner-slot" style={{ height: bannerHeight(admin), marginTop: 16 }}>
          {slots.showBanner ? (
            <Banner seriesId={seriesId} count={slots.backlog} one={one} many={many} admin={admin} />
          ) : null}
        </View>
      ) : null}
      {slots.stripSlot ? (
        <View
          testID="series-strip-slot"
          style={{ height: STRIP_H, marginTop: 8, justifyContent: 'center' }}
        >
          {slots.seriesDownloads > 0 ? (
            <Pressable
              testID="series-strip"
              accessibilityRole="link"
              onPress={onOpenActivity}
              // Fills the 40 pt slot; the slop makes a 44 pt target.
              hitSlop={{ top: 2, bottom: 2 }}
              style={{ height: STRIP_H, justifyContent: 'center' }}
            >
              <Text
                numberOfLines={1}
                style={{ fontFamily: fonts.mono.regular, fontSize: 12.5, color: t.primary }}
              >
                {`${slots.seriesDownloads} ${slots.seriesDownloads === 1 ? 'download' : 'downloads'} in progress for this series · View in Activity`}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </>
  );
}
