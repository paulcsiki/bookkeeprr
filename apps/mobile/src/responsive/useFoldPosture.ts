import { useEffect, useMemo } from 'react';
import { resolveFold, type FoldInfo } from './fold';
import { attachFoldSource } from './foldSource';
import { useFoldStore } from './foldStore';
import { useLayout } from './useLayout';

/**
 * Fold posture and fold line for the unfolded screen (spec:
 * 2026-11-23-foldable-foundation-design.md). Never throws and needs no native
 * support: without a source it reports `flat` with the fold line at the window
 * centre. `EXPO_PUBLIC_MOBILE_E2E_FORCE_POSTURE` (`flat` | `tabletop` | `book`)
 * forces a posture together with `EXPO_PUBLIC_MOBILE_E2E_FORCE_TABLET=foldable-unfolded`.
 */
export function useFoldPosture(): FoldInfo {
  const layout = useLayout();
  const raw = useFoldStore((s) => s.raw);
  useEffect(() => attachFoldSource(), []);
  const forced = process.env.EXPO_PUBLIC_MOBILE_E2E_FORCE_POSTURE;
  const { class: cls, width, height } = layout;
  return useMemo(
    () => resolveFold(raw, { class: cls, width, height }, forced),
    [raw, cls, width, height, forced],
  );
}
