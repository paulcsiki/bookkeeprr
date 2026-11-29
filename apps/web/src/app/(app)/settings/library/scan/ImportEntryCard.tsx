'use client';

import Link from 'next/link';
import { FolderInput } from 'lucide-react';
import { SettingsCard } from '@/components/settings/ui';
import { Button } from '@/components/ui/button';

/**
 * Entry card pointing at Library import. A client component so the Lucide
 * icon (a component, not serializable) never crosses the server/client
 * boundary from the page.
 */
export function ImportEntryCard(): React.JSX.Element {
  return (
    <SettingsCard
      icon={FolderInput}
      title="Library import"
      desc="Every content type is supported: manga and comics, light novels, ebooks and audiobooks. Files stay where they are."
      right={
        <Button asChild size="sm">
          <Link href="/library/import">Open Library import</Link>
        </Button>
      }
    />
  );
}
