import { NON_ADMIN_SETTINGS_HOME } from '@/components/shell/settings-nav';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { getSessionByToken } from '@/server/db/sessions';
import { getUser } from '@/server/db/users';
import { oidcConfigSetting, isLocalLoginForcedOn } from '@/server/db/settings/oidc';
import { forwardAuthConfigSetting } from '@/server/db/settings/forward-auth';
import { activeUntrustedProxyWarning } from '@/server/auth/forward-auth/peer';
import { Cards, PageHead } from '@/components/settings/ui';
import { OidcForm, type OidcFormConfig } from './OidcForm';
import { PublicUrlForm } from './PublicUrlForm';
import { ForwardAuthForm, type ForwardAuthFormConfig } from './ForwardAuthForm';

export const dynamic = 'force-dynamic';

const MASK = '••••••••';

export default async function SettingsAuthPage(): Promise<React.JSX.Element> {
  const jar = await cookies();
  const token = jar.get('bookkeeprr_session')?.value ?? null;
  if (token === null) redirect('/login?next=/settings/auth');
  const session = await getSessionByToken(token);
  if (session === null || session.expiresAt <= new Date()) redirect('/login?next=/settings/auth');
  const user = await getUser(session.userId);
  if (user === null || user.disabled) redirect('/login?next=/settings/auth');
  if (user.role !== 'admin') redirect(NON_ADMIN_SETTINGS_HOME);

  const oidc = await oidcConfigSetting.get();
  const fwd = await forwardAuthConfigSetting.get();
  const oidcInitial: OidcFormConfig = {
    ...oidc,
    clientSecret: oidc.clientSecret.length > 0 ? MASK : '',
    localLoginDisabled: oidc.localLoginDisabled ?? false,
  };
  // Never send the shared secret to the browser.
  const forwardInitial: ForwardAuthFormConfig = {
    ...fwd,
    secretHeaderName: fwd.secretHeaderName ?? '',
    secretValue: (fwd.secretValue ?? '').length > 0 ? MASK : '',
  };
  return (
    <>
      <PageHead
        title="Sign-in"
        desc="Email and password sign-in works unless you turn it off. Add single sign-on through your identity provider, or reverse-proxy sign-in through your proxy."
      />
      <Cards>
        <PublicUrlForm />
        <OidcForm initial={oidcInitial} localLoginForcedOn={isLocalLoginForcedOn()} />
        <ForwardAuthForm
          initial={forwardInitial}
          proxyWarning={activeUntrustedProxyWarning(fwd.trustedProxies)}
        />
      </Cards>
    </>
  );
}
