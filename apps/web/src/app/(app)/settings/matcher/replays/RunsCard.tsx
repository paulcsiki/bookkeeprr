'use client';

import { History } from 'lucide-react';
import { SettingsCard } from '@/components/settings/ui';

/**
 * The "Runs" card. A client component so the Lucide icon (a component, not
 * serializable) never crosses the server/client boundary from the page.
 */
export function RunsCard({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <SettingsCard title="Runs" icon={History}>
      {children}
    </SettingsCard>
  );
}
