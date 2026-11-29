import { CoverWall } from '@bookkeeprr/ui';
import {
  oidcConfigSetting,
  isOidcConfigured,
  localLoginDisabledFor,
} from '@/server/db/settings/oidc';
import { safeNext } from '@/lib/safe-next';
import { LoginForm } from './LoginForm';

export const dynamic = 'force-dynamic';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; return_to?: string }>;
}): Promise<React.JSX.Element> {
  // The mobile/tablet app opens this page inside an in-app auth session,
  // passing a `return_to` deep link. That session presents as a narrow centred
  // card (iPad) or a phone-width sheet, so `.login-embedded` centres the card
  // instead of pinning it to the left.
  const sp = await searchParams;
  const returnTo =
    typeof sp.return_to === 'string' && sp.return_to.length > 0 ? sp.return_to : null;
  const embedded = returnTo !== null;

  // Same answer as GET /api/auth/oidc/info, read on the server so the SSO
  // button and the SSO-only state render without a flash of the password form.
  const cfg = await oidcConfigSetting.get();
  const oidc = {
    enabled: isOidcConfigured(cfg),
    buttonLabel: cfg.buttonLabel,
    localDisabled: localLoginDisabledFor(cfg),
  };

  return (
    <main className={`login-stage${embedded ? ' login-embedded' : ''}`}>
      {/* `responsive` sizes the wall to the viewport (12x10 is the floor / SSR seed). */}
      <CoverWall cols={12} perCol={10} responsive />
      <div className="login-scrim" />
      <div className="login-vignette" />
      <div className="login-content">
        <LoginForm next={safeNext(sp.next)} returnTo={returnTo} oidc={oidc} />
      </div>
    </main>
  );
}
