'use client';

import { useState } from 'react';
import { ConnectAgentPanel } from './ConnectAgentPanel';
import { ConnectedAgentsList } from './ConnectedAgentsList';
import { CreateAgentTokenDialog } from './CreateAgentTokenDialog';

/** Account > AI agents: setup instructions, connected agents and manual tokens. */
export function AiAgentsSection({ role }: { role: 'admin' | 'user' }): React.JSX.Element {
  const [creating, setCreating] = useState(false);
  const openCreate = (): void => setCreating(true);

  return (
    <div className="flex flex-col gap-6">
      <ConnectAgentPanel onCreateToken={openCreate} />
      <ConnectedAgentsList onCreateToken={openCreate} />
      <CreateAgentTokenDialog open={creating} onOpenChange={setCreating} role={role} />
    </div>
  );
}
