import { NON_ADMIN_SETTINGS_HOME } from '@/components/shell/settings-nav';
import { redirect } from 'next/navigation';
import { getActor } from '@/server/auth/get-actor';
import { getBuildInfo } from '@/server/build-info';
import { updatesConfigSetting, updatesStateSetting } from '@/server/db/settings/updates';
import {
  deploymentModeOverrideSetting,
  type DeploymentModeOverride,
} from '@/server/db/settings/deployment';
import { detectDeploymentMode, getEffectiveDeploymentMode } from '@/server/deployment/mode';
import { UpdatesForm } from './UpdatesForm';

export const dynamic = 'force-dynamic';

export default async function UpdatesPage(): Promise<React.JSX.Element> {
  const actor = await getActor();
  if (!actor || actor.role !== 'admin') redirect(NON_ADMIN_SETTINGS_HOME);

  const [config, state, override, effectiveMode] = await Promise.all([
    updatesConfigSetting.get(),
    updatesStateSetting.get(),
    deploymentModeOverrideSetting.get(),
    getEffectiveDeploymentMode(),
  ]);
  const detected = detectDeploymentMode();
  const buildInfo = getBuildInfo();

  return (
    <UpdatesForm
      initial={{
        config,
        state,
        override: override as DeploymentModeOverride,
        detected,
        effectiveMode,
        buildInfo,
      }}
    />
  );
}
