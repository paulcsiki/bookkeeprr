'use client';

import type { AddSheetTarget } from './result-adapter';
import type { SuwayomiAddContext } from '@/components/suwayomi/add-context';
import { AddSheet } from './AddSheet';
import { ComicAddSheet } from '@/app/(app)/add/ComicAddSheet';
import { LightNovelAddSheet } from '@/app/(app)/add/LightNovelAddSheet';
import { EbookSingleSheet } from '@/app/(app)/add/ebook/EbookSingleSheet';
import { AudiobookAddSheet } from '@/app/(app)/add/audiobook/AudiobookAddSheet';

/**
 * Renders the per-type Add sheet for a configure target. Each sheet is a
 * self-contained Radix Sheet that calls `onClose` on dismiss. Shared by the
 * global AddDialog and the Discover detail modal so the "Add & configure" path
 * is identical across both.
 *
 * `groupId` is the AddDialog's "Add into" selection (null/omitted = Library
 * root) — forwarded into every sheet's POST /api/series body.
 *
 * `suwayomi` (manga and comic only) links the new series to a Suwayomi manga
 * on create; the other sheets ignore it.
 *
 * `onAdded` runs once the series is created, so the caller can mark the
 * result as added (`onClose` also runs on a plain dismiss).
 */
export function ConfigureSheet({
  target,
  onClose,
  groupId = null,
  suwayomi,
  onAdded,
  onNavigate,
}: {
  target: AddSheetTarget;
  onClose: () => void;
  groupId?: number | null;
  suwayomi?: SuwayomiAddContext;
  onAdded?: (seriesId?: number) => void;
  /** Runs before a "View series" toast action navigates (closes the host modal). */
  onNavigate?: () => void;
}): React.JSX.Element {
  const common = { groupId, onClose, onAdded };
  switch (target.type) {
    case 'manga':
      return <AddSheet hit={target.hit} suwayomi={suwayomi} onNavigate={onNavigate} {...common} />;
    case 'light_novel':
      return <LightNovelAddSheet hit={target.hit} {...common} />;
    case 'comic':
      return <ComicAddSheet hit={target.hit} suwayomi={suwayomi} {...common} />;
    case 'ebook':
      return <EbookSingleSheet hit={target.hit} {...common} />;
    case 'audiobook':
      return <AudiobookAddSheet hit={target.hit} {...common} />;
  }
}
