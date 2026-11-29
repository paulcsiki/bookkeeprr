import { useState } from 'react';
import { View } from 'react-native';
import { UserPlus, Wand2 } from 'lucide-react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  Banner,
  Button,
  Card,
  CodeBox,
  Field,
  Lead,
  Screen,
  Segmented,
  SwitchRow,
  TextField,
  toast,
} from '@/components/kit';
import { useCreateUser } from '@/api/hooks';
import { validatePassword } from '@/api/schemas';
import { ApiError } from '@/api/client';
import type { SettingsStackParamList } from '@/navigation/types';
import { useOnlineGate } from '@/features/system/online';
import { generatePassword } from '@/features/settings/server/format';
import { EMAIL_MAX_LENGTH, emailProblem, isValidEmail } from '@bookkeeprr/logic';

type Nav = NativeStackNavigationProp<SettingsStackParamList, 'CreateUser'>;
type Role = 'admin' | 'user';

/**
 * Add a user who signs in with an email and a password (design "Add user").
 * Validates the email and the minimum password length before posting and
 * surfaces server 409s (e.g. "An account with this email already exists")
 * inline. A generated password is shown in a copyable box so the admin can
 * hand it over. Pushed onto the SettingsStack; pops back on success.
 */
export default function CreateUser() {
  const nav = useNavigation<Nav>();
  const create = useCreateUser();
  const { gate, disabledProps } = useOnlineGate();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [generated, setGenerated] = useState<string | null>(null);
  const [role, setRole] = useState<Role>('user');
  const [must, setMust] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [emailTouched, setEmailTouched] = useState(false);
  const [pwTouched, setPwTouched] = useState(false);

  const emailErr = emailTouched && !isValidEmail(email) ? emailProblem(email) : null;
  const pwErr = pwTouched && password !== '' ? validatePassword(password) : null;
  const ready = isValidEmail(email) && validatePassword(password) === null;

  async function submit() {
    setErr(null);
    setEmailTouched(true);
    setPwTouched(true);
    if (!ready) return;
    try {
      await create.mutateAsync({
        // Accounts sign in with their email (the API's `username` holds it).
        username: email.trim(),
        password,
        role,
        mustChangePassword: must,
        ...(name.trim() !== '' ? { displayName: name.trim() } : {}),
      });
      toast({ message: 'User created', tone: 'ok' });
      nav.goBack();
    } catch (e) {
      setErr(
        e instanceof ApiError
          ? ((e.body as { message?: string })?.message ?? 'Could not create user')
          : 'Could not create user',
      );
    }
  }

  return (
    <Screen
      testID="screen-create-user"
      title="Add user"
      back={{ label: 'Users', onPress: () => nav.goBack() }}
    >
      <Lead>
        For people who sign in with an email and password. Single sign-on users are created the
        first time they sign in.
      </Lead>
      <View style={{ marginTop: 16, gap: 16 }}>
        {err ? (
          <Banner tone="err" testID="create-user-error">
            {err}
          </Banner>
        ) : null}
        <Card title="Account">
          <TextField
            testID="cu-username"
            label="Email"
            value={email}
            onChangeText={setEmail}
            onBlur={() => setEmailTouched(true)}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="off"
            maxLength={EMAIL_MAX_LENGTH}
            helper="They sign in with this address."
            {...(emailErr ? { error: emailErr } : {})}
          />
          <TextField
            testID="cu-display-name"
            label="Display name"
            value={name}
            onChangeText={setName}
            autoCapitalize="words"
            autoCorrect={false}
            maxLength={80}
            helper="Optional. Shown instead of the email."
          />
          <TextField
            testID="cu-password"
            label="Initial password"
            value={password}
            onChangeText={(v) => {
              setPassword(v);
              setGenerated(null);
            }}
            onBlur={() => setPwTouched(true)}
            secureTextEntry
            // An admin sets someone else's temporary password: not this phone's
            // credential, so no strong-password offer or Save Password prompt.
            autoComplete="off"
            helper="At least 8 characters. Share it with them yourself."
            {...(pwErr ? { error: pwErr } : {})}
          />
          <Button
            testID="cu-generate"
            label="Generate a password"
            icon={Wand2}
            variant="secondary"
            onPress={() => {
              const next = generatePassword();
              setPassword(next);
              setGenerated(next);
              setPwTouched(true);
            }}
          />
          {generated ? (
            <Field label="Generated password" hint="Copy it now and send it to them.">
              <CodeBox testID="cu-generated" value={generated} copyLabel="Copy password" />
            </Field>
          ) : null}
          <Field label="Role">
            <Segmented<Role>
              testID="cu-role"
              label="Role"
              size="sm"
              value={role}
              onChange={setRole}
              options={[
                { value: 'user', label: 'Member', testID: 'cu-role-user' },
                { value: 'admin', label: 'Admin', testID: 'cu-role-admin' },
              ]}
            />
          </Field>
          <SwitchRow
            testID="cu-must"
            label="Ask for a new password at first sign-in"
            on={must}
            onChange={setMust}
          />
        </Card>
        <Button
          testID="cu-submit"
          label={create.isPending ? 'Adding…' : 'Add user'}
          icon={UserPlus}
          size="lg"
          loading={create.isPending}
          disabled={disabledProps.disabled}
          onPress={gate(submit)}
        />
      </View>
    </Screen>
  );
}
