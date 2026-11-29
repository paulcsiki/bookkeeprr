import { Lock } from 'lucide-react-native';
import { Banner, Card, SwitchRow } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';

/**
 * "Email and password": whether people can sign in with a password. It can only
 * be turned off once single sign-on is set up, so nobody locks themselves out;
 * the break-glass setting is spelled out for when the identity provider breaks.
 */
export function PasswordCard({
  passwordOn,
  ssoReady,
  onChange,
}: {
  passwordOn: boolean;
  ssoReady: boolean;
  onChange: (on: boolean) => void;
}) {
  const t = useTokens();
  return (
    <Card
      testID="auth-password-card"
      title="Email and password"
      desc="Works alongside single sign-on unless you turn it off."
      action={<Lock size={16} color={t.textMuted} />}
    >
      <SwitchRow
        testID="password-signin"
        label="Password sign-in"
        hint={
          ssoReady
            ? 'Turn off to make single sign-on the only way in.'
            : 'Set up single sign-on before turning this off.'
        }
        on={passwordOn}
        disabled={passwordOn && !ssoReady}
        onChange={onChange}
      />
      {!passwordOn ? (
        <Banner tone="warn" title="Only single sign-on can sign in." testID="password-off-note">
          QR sign-in, API keys and reverse-proxy sign-in keep working. If your identity provider
          breaks, set BOOKKEEPRR_ALLOW_LOCAL_LOGIN=1 on the server and restart it.
        </Banner>
      ) : null}
    </Card>
  );
}
