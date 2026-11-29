import { redirect } from 'next/navigation';
import { NON_ADMIN_SETTINGS_HOME } from '@/components/shell/settings-nav';
import { getActor } from '@/server/auth/get-actor';
import {
  countSeriesUsingQualityProfile,
  getDefaultQualityProfile,
  listQualityProfiles,
} from '@/server/db/quality-profiles';
import { Cards, PageHead } from '@/components/settings/ui';
import { NewProfileButton, QualityProfilesForm, type ProfileView } from './QualityProfilesForm';

export const dynamic = 'force-dynamic';

function list(json: string): string[] {
  try {
    const v = JSON.parse(json);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Quality profiles: preferred groups, languages, size bounds and batch preference. */
export default async function QualityProfilesPage(): Promise<React.JSX.Element> {
  const actor = await getActor();
  if (actor === null) redirect('/login?next=/settings/quality-profiles');
  if (actor.role !== 'admin') redirect(NON_ADMIN_SETTINGS_HOME);
  const defaultId = (await getDefaultQualityProfile())?.id ?? null;
  const rows = await listQualityProfiles();
  const profiles: ProfileView[] = await Promise.all(
    rows
      .sort((a, b) => a.id - b.id)
      .map(async (r) => ({
        id: r.id,
        name: r.name,
        preferredGroups: list(r.preferredGroupsJson),
        preferredLanguages: list(r.preferredLanguagesJson),
        minSizeMb: r.minSizeMb,
        maxSizeMb: r.maxSizeMb,
        preferCompleteBatches: r.preferCompleteBatches,
        isDefault: r.id === defaultId,
        seriesCount: await countSeriesUsingQualityProfile(r.id),
      })),
  );
  return (
    <>
      <PageHead
        title="Quality profiles"
        desc="Which releases a series accepts and prefers. Each series uses one profile, picked when it is added; new series get the default."
        actions={<NewProfileButton />}
      />
      <Cards>
        <QualityProfilesForm profiles={profiles} />
      </Cards>
    </>
  );
}
