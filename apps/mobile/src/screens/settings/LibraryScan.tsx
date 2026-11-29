import { LibraryPage } from '@/features/settings/library/LibraryPage';
import { ImportFlow } from '@/features/library/import/ImportFlow';

/**
 * Settings > Import from disk, and the library's "Import a folder": web's one
 * import flow. Scan the library folders or any folder, review the matches,
 * import the checked rows. Admin only. The flow owns the scrolling (its rows
 * are a virtualized list), so the page frame does not scroll.
 */
export default function LibraryScan() {
  return (
    <LibraryPage
      title="Import from disk"
      testID="screen-library-scan"
      readonlyTestID="scan-readonly-note"
      offlineMessage="Importing needs a connection to the server."
      scroll={false}
    >
      <ImportFlow />
    </LibraryPage>
  );
}
