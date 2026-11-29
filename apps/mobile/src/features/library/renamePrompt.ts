import { toast } from '@/state/toastStore';
import { requestRenameAll, requestSeriesRename } from '@/state/renamePromptStore';

/** Where "Rename files" leads: one series' rename preview, or Rename all. */
export type RenameTarget = { kind: 'series'; seriesId: number } | { kind: 'all' };

/**
 * After a change that alters where files belong (a series moved to a group, a
 * group renamed, naming templates saved) offer the existing rename. Nothing
 * moves until the admin confirms in the preview. No-op when nothing is
 * misplaced. Copy matches the web prompt.
 */
export function promptRenameFiles(misplacedFiles: number | undefined, target: RenameTarget): void {
  if (misplacedFiles === undefined || misplacedFiles <= 0) return;
  toast({
    message: `${misplacedFiles} file${misplacedFiles === 1 ? ' is' : 's are'} now in the wrong folder or named the old way`,
    sub: 'Rename them to match the naming templates. You can review the moves first.',
    durationMs: 10_000,
    action: {
      label: 'Rename files',
      onPress: () =>
        target.kind === 'all' ? requestRenameAll() : requestSeriesRename(target.seriesId),
    },
  });
}
