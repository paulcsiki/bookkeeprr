import { NON_ADMIN_SETTINGS_HOME } from '@/components/shell/settings-nav';
import { redirect } from 'next/navigation';
import { getActor } from '@/server/auth/get-actor';
import { autoGrabSetting } from '@/server/db/settings/auto-grab';
import {
  scoringWeightsSetting,
  adultFilterSetting,
  matcherAutoReplaySetting,
  DEFAULT_WEIGHTS,
} from '@/server/db/settings/matcher';
import { Cards, PageHead } from '@/components/settings/ui';
import { AutoGrabForm } from '../auto-grab/AutoGrabForm';
import { MatcherForm } from '../matcher/MatcherForm';
import { ReplayCard } from '../matcher/ReplayCard';

export const dynamic = 'force-dynamic';

/** Automatic grabbing, scoring weights, the adult filter and matcher replays. */
export default async function ReleaseMatchingPage(): Promise<React.JSX.Element> {
  const actor = await getActor();
  if (actor === null) redirect('/login?next=/settings/matching');
  if (actor.role !== 'admin') redirect(NON_ADMIN_SETTINGS_HOME);
  const [autoGrab, weights, adultFilter, autoReplay] = await Promise.all([
    autoGrabSetting.get(),
    scoringWeightsSetting.get(),
    adultFilterSetting.get(),
    matcherAutoReplaySetting.get(),
  ]);
  return (
    <>
      <PageHead
        title="Release matching"
        desc="How releases are scored and which one gets grabbed. Changes apply on the next indexer poll, missing search or interactive search."
      />
      <Cards>
        <AutoGrabForm initial={autoGrab} />
        <MatcherForm initial={{ weights, adultFilter }} defaults={DEFAULT_WEIGHTS} />
        <ReplayCard initialAutoReplay={autoReplay} />
      </Cards>
    </>
  );
}
