import { useState } from 'react';
import { Text, View } from 'react-native';
import { AdaptiveSheet, Banner, SwitchRow, TextField } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { text } from '@/theme/typography';
import { useResetUserPassword } from '@/api/hooks';
import { validatePassword } from '@/api/schemas';
import { ApiError } from '@/api/client';
import type { UserRow } from '@/api/schemas';
import { useOnlineGate } from '@/features/system/online';

const REVOCATION_NOTE =
  'They are signed out everywhere (web sessions, mobile apps and AI agents) and their calendar feed link is replaced, so calendar apps need the new link. Personal API keys are not revoked. Resetting your own password keeps this device signed in.';

/**
 * Sheet to reset one user's password (design "Reset password"). Validates the
 * minimum length client-side, then sets the temporary password; "ask for a new
 * password at next sign-in" defaults on. `onDone` closes everything, `onClose`
 * goes back to the user's actions.
 */
export function ResetPasswordSheet({
  user,
  open,
  onClose,
  onDone,
}: {
  user: UserRow;
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTokens();
  const reset = useResetUserPassword();
  const { gate } = useOnlineGate();
  const [password, setPassword] = useState('');
  const [must, setMust] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const pwErr = touched ? validatePassword(password) : null;

  async function submit() {
    setErr(null);
    setTouched(true);
    if (validatePassword(password)) return;
    try {
      await reset.mutateAsync({ id: user.id, newPassword: password, mustChangePassword: must });
      setPassword('');
      setTouched(false);
      onDone();
    } catch (e) {
      setErr(
        e instanceof ApiError
          ? ((e.body as { message?: string })?.message ?? 'Could not reset password')
          : 'Could not reset password',
      );
    }
  }

  return (
    <AdaptiveSheet
      testID="reset-password-sheet"
      open={open}
      onClose={onClose}
      label="Reset password"
      avoidKeyboard
      title="Reset password"
      sub={`Sets a temporary password for ${user.username}.`}
      onDone={gate(() => void submit())}
      doneLabel={reset.isPending ? 'Saving' : 'Reset'}
      doneDisabled={reset.isPending || password.length < 8}
    >
      <View style={{ paddingHorizontal: 20, paddingBottom: 20, gap: 16 }}>
        {err ? (
          <Banner tone="err" testID="reset-password-error">
            {err}
          </Banner>
        ) : null}
        <TextField
          testID="rp-password"
          label="New password"
          value={password}
          onChangeText={setPassword}
          onBlur={() => setTouched(true)}
          secureTextEntry
          // An admin sets someone else's temporary password: the system must not
          // offer to generate or save it as this phone's own credential (on iOS 27
          // the new-password field also swallowed typed text on the simulator).
          autoComplete="off"
          helper="At least 8 characters."
          {...(pwErr ? { error: pwErr } : {})}
        />
        <SwitchRow
          testID="rp-must"
          label="Ask for a new password at next sign-in"
          on={must}
          onChange={setMust}
        />
        <Text testID="rp-revocation-note" style={[text.rowSub, { color: t.textMuted }]}>
          {REVOCATION_NOTE}
        </Text>
      </View>
    </AdaptiveSheet>
  );
}
