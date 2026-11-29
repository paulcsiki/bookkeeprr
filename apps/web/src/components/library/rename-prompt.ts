import { toast } from 'sonner';

/** Where the "Rename files" action leads: one series' rename, or rename-all. */
export function seriesRenameHref(seriesId: number): string {
  return `/library/${seriesId}?action=rename`;
}
export const RENAME_ALL_HREF = '/library?action=rename-all';

/**
 * After a change that alters where files belong (title, group, naming
 * template), offer to run the existing rename. Nothing moves until the user
 * confirms in the rename preview. No-op when nothing is misplaced.
 */
export function promptRenameFiles(
  misplacedFiles: number | undefined,
  href: string,
  navigate: (href: string) => void,
): void {
  if (misplacedFiles === undefined || misplacedFiles <= 0) return;
  toast.info(
    `${misplacedFiles} file${misplacedFiles === 1 ? ' is' : 's are'} now in the wrong folder or named the old way`,
    {
      description: 'Rename them to match the naming templates. You can review the moves first.',
      action: { label: 'Rename files', onClick: () => navigate(href) },
      duration: 10_000,
    },
  );
}
