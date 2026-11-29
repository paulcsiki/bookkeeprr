import { notFound, redirect } from 'next/navigation';
import { NON_ADMIN_SETTINGS_HOME } from '@/components/shell/settings-nav';
import { getActor } from '@/server/auth/get-actor';
import Link from 'next/link';
import { getReplayRun } from '@/server/db/replay-runs';
import { getSeries } from '@/server/db/series';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PageHead } from '@/components/settings/ui';
import { ReplayDetail } from './ReplayDetail';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ runId: string }> };

export default async function ReplayDetailPage({ params }: Props): Promise<React.JSX.Element> {
  const { runId: runIdRaw } = await params;
  const actor = await getActor();
  if (actor === null)
    redirect(`/login?next=/settings/matcher/replays/${encodeURIComponent(runIdRaw)}`);
  if (actor.role !== 'admin') redirect(NON_ADMIN_SETTINGS_HOME);
  const runId = Number(runIdRaw);
  if (!Number.isInteger(runId) || runId <= 0) notFound();
  const run = await getReplayRun(runId);
  if (!run) notFound();

  let seriesTitle: string | null = null;
  if (run.seriesId !== null) {
    const s = await getSeries(run.seriesId);
    seriesTitle = s
      ? (s.titleEnglish ?? s.titleRomaji ?? s.titleNative ?? `Series #${s.id}`)
      : null;
  }

  const initialRun = {
    ...JSON.parse(JSON.stringify(run)),
    seriesId: run.seriesId,
    seriesTitle,
  };

  return (
    <>
      <PageHead
        title={`Replay run #${run.id}`}
        desc="Decisions that change under the run's snapshot of weights and filter. Grab the flipped releases you want."
        actions={
          <>
            <Button asChild variant="ghost" size="sm">
              <Link href="/settings/matcher/replays">
                <ArrowLeft aria-hidden /> History
              </Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href="/settings/matching">Release matching</Link>
            </Button>
          </>
        }
      />
      <ReplayDetail runId={run.id} initialRun={initialRun} />
    </>
  );
}
