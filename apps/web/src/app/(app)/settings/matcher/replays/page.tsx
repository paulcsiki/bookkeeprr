import { redirect } from 'next/navigation';
import { NON_ADMIN_SETTINGS_HOME } from '@/components/shell/settings-nav';
import { getActor } from '@/server/auth/get-actor';
import Link from 'next/link';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { listReplayRuns } from '@/server/db/replay-runs';
import { Button } from '@/components/ui/button';
import { Cards, CardBody, PageHead, StatusPill } from '@/components/settings/ui';
import { RunsCard } from './RunsCard';
import { replayStatusTone } from './status';

export const dynamic = 'force-dynamic';

export default async function ReplaysHistoryPage(): Promise<React.JSX.Element> {
  const actor = await getActor();
  if (actor === null) redirect('/login?next=/settings/matcher/replays');
  if (actor.role !== 'admin') redirect(NON_ADMIN_SETTINGS_HOME);
  const runs = await listReplayRuns(50);
  return (
    <>
      <PageHead
        title="Replay history"
        desc="Past matcher replays, newest first. Open a run to review the decisions that changed."
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href="/settings/matching">
              <ArrowLeft aria-hidden /> Release matching
            </Link>
          </Button>
        }
      />
      <Cards>
        <RunsCard>
          {runs.length === 0 ? (
            <CardBody className="text-[13px] text-muted-foreground">No replays yet.</CardBody>
          ) : (
            runs.map((r) => (
              <Link
                key={r.id}
                href={`/settings/matcher/replays/${r.id}`}
                className="flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-hover"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[13.5px] text-foreground">Run #{r.id}</span>
                    <StatusPill tone={replayStatusTone(r.status)}>{r.status}</StatusPill>
                    <span className="text-[13px] text-muted-foreground">
                      {r.windowDays === null ? 'All retained' : `Last ${r.windowDays} days`}
                    </span>
                  </div>
                  <div className="mt-1 text-[12.5px] text-muted-foreground">
                    <span className="font-mono">{r.releasesTotal}</span> evaluated ·{' '}
                    <span className="font-mono">{r.releasesFlipped}</span> flipped ·{' '}
                    <span className="font-mono">{r.releasesRescored}</span> rescored
                    {r.errorMessage ? (
                      <span className="ml-2 text-err">{r.errorMessage}</span>
                    ) : null}
                  </div>
                </div>
                <span className="hidden shrink-0 font-mono text-[12px] text-muted-foreground sm:inline">
                  {new Date(r.triggeredAt).toLocaleString()}
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
              </Link>
            ))
          )}
        </RunsCard>
      </Cards>
    </>
  );
}
