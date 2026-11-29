import { useEffect } from 'react';
import { CommonActions, useNavigation, type NavigationAction } from '@react-navigation/native';
import { RenameAllSheet } from '@/features/library/RenameAllSheet';
import { clearRenameAll, useRenamePrompt } from '@/state/renamePromptStore';

type NavState = { index?: number; routes: { name: string; params?: unknown; state?: NavState }[] };

/** The `seriesId` of the series screen currently focused, if any. */
function focusedSeriesId(state: NavState | undefined): string | null {
  let cur = state;
  let route: NavState['routes'][number] | undefined;
  while (cur) {
    route = cur.routes[cur.index ?? cur.routes.length - 1];
    cur = route?.state;
  }
  if (route?.name !== 'SeriesOverview') return null;
  return (route.params as { seriesId?: string } | undefined)?.seriesId ?? null;
}

/**
 * App-level host of the "Rename files" prompt: opens Rename all for a group or
 * template change, and brings a series' screen up for a series change (that
 * screen opens its own rename preview and clears the request).
 */
export function RenamePromptHost() {
  const all = useRenamePrompt((s) => s.all);
  const seriesId = useRenamePrompt((s) => s.seriesId);
  const navigation = useNavigation();

  useEffect(() => {
    if (seriesId === null) return;
    if (focusedSeriesId(navigation.getState() as NavState | undefined) === String(seriesId)) return;
    // The series screen may already be showing (and consumes the request); this
    // only makes sure it is open. The Library stack is seeded with its list so
    // back returns to it.
    navigation.dispatch(
      CommonActions.navigate('Library', {
        state: {
          index: 1,
          routes: [
            { name: 'LibraryHome' },
            { name: 'SeriesOverview', params: { seriesId: String(seriesId) } },
          ],
        },
      }) as NavigationAction,
    );
  }, [seriesId, navigation]);

  return all ? <RenameAllSheet open onClose={clearRenameAll} /> : null;
}
