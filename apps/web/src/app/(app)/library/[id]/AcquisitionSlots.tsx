'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { SeriesAcquisition } from '@/server/acquisition/series-acquisition';
import { BANNER_SLOT, FutureMonitoringBanner } from './FutureMonitoringBanner';

export type AcquisitionSlotState = {
  backlog: number;
  showBanner: boolean;
  bannerSlot: boolean;
  seriesDownloads: number;
  stripSlot: boolean;
};

/**
 * Shared by the Volumes and Chapters tabs. The banner slot is reserved from the
 * server render when the series is on future with something not on disk, or
 * once the banner has shown, and then kept for the life of the page so the
 * content below never moves. The series strip likewise keeps its slot once seen.
 */
export function useAcquisitionSlots(input: {
  acquisition: SeriesAcquisition | undefined;
  kind: 'volume' | 'chapter';
  /** Series monitoring from the server render. */
  monitoring: string | undefined;
  /** Something is released but not on disk (server-rendered). */
  hasNotOnDisk: boolean;
}): AcquisitionSlotState {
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
  const seriesDownloads = acquisition?.unitTargeting === 'series' ? acquisition.seriesDownloads : 0;
  const [stripLast, setStripLast] = useState(0);
  useEffect(() => {
    if (seriesDownloads > 0) setStripLast(seriesDownloads);
  }, [seriesDownloads]);
  return {
    backlog,
    showBanner,
    bannerSlot,
    seriesDownloads,
    stripSlot: seriesDownloads > 0 || stripLast > 0,
  };
}

export function AcquisitionSlots({
  slots,
  seriesId,
  one,
  many,
  canChange,
  onChanged,
}: {
  slots: AcquisitionSlotState;
  seriesId: number;
  one: string;
  many: string;
  /** Admins may switch to Monitor all; others only see the sentence. */
  canChange: boolean;
  onChanged?: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <>
      {slots.bannerSlot && (
        <div data-testid="future-banner-slot" className={BANNER_SLOT}>
          {slots.showBanner && (
            <FutureMonitoringBanner
              seriesId={seriesId}
              count={slots.backlog}
              one={one}
              many={many}
              canChange={canChange}
              onChanged={onChanged}
            />
          )}
        </div>
      )}
      {slots.stripSlot && (
        <div data-testid="series-strip-slot" className="mb-5 flex h-10 items-center">
          {slots.seriesDownloads > 0 && (
            <Link
              href={`/activity?series=${seriesId}`}
              className="font-mono text-[12.5px] text-primary hover:underline"
            >
              {`${slots.seriesDownloads} ${slots.seriesDownloads === 1 ? 'download' : 'downloads'} in progress for this series · View in Activity`}
            </Link>
          )}
        </div>
      )}
    </>
  );
}
