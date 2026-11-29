import { getActor } from '@/server/auth/get-actor';
import { PageHead } from '../components/ui';
import { AiAgentsSection } from '../components/AiAgentsSection';

export const dynamic = 'force-dynamic';

export default async function AccountAiAgentsPage(): Promise<React.JSX.Element> {
  // The account layout already redirects signed-out visitors.
  const actor = await getActor();
  return (
    <>
      <PageHead
        title="AI agents"
        desc="Let an assistant like Claude or Codex use bookkeeprr for you through MCP. Each agent acts as you, for 7, 30 or 90 days, and you can revoke it anytime."
      />
      <AiAgentsSection role={actor?.role ?? 'user'} />
    </>
  );
}
