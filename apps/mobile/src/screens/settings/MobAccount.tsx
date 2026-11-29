import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AlertTriangle, ImagePlus, ShieldCheck, ShieldOff, Trash2 } from 'lucide-react-native';
import { emailProblem, isValidEmail } from '@bookkeeprr/logic';
import {
  AdaptiveSheet,
  Avatar,
  Button,
  Card,
  EmptyState,
  Field,
  ListRow,
  OfflineBanner,
  SaveBar,
  Screen,
  Skeleton,
  TextField,
  Toggle,
  toast,
  useDeviceNoun,
  useDirty,
} from '@/components/kit';
import { formatBytes } from '@bookkeeprr/logic';
import { useQuery } from '@tanstack/react-query';
import { currentAccountDownloadsBytes } from '@/state/readerDownloadsStore';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { useMe } from '@/api/hooks';
import { useProfile } from '@/state/profileStore';
import {
  accountErrorMessage,
  avatarErrorMessage,
  useAccount,
  useChangePassword,
  useDeleteAccount,
  useRemoveAvatar,
  useUpdateProfile,
  useUploadAvatar,
} from '@/api/hooks/useAccount';
import { pickAvatarImage } from '@/lib/pickAvatarImage';
import { SettingsOfflineState } from '@/features/settings/SettingsOfflineState';
import { useIsOnline, useOnlineGate } from '@/features/system/online';
import type { SettingsStackParamList } from '@/navigation/types';

type Nav = NativeStackNavigationProp<SettingsStackParamList>;

const MIN_PASSWORD = 8;

const SSO_COPY = {
  oidc: 'single sign-on',
  forward_auth: 'your reverse proxy',
} as const;

/** Account: your details, password, two-factor and account deletion. */
export function MobAccount() {
  const t = useTokens();
  const profile = useProfile();
  const navigation = useNavigation<Nav>();
  const online = useIsOnline();
  const { gate } = useOnlineGate();
  const me = useMe();
  const account = useAccount();
  const updateProfile = useUpdateProfile();
  const changePassword = useChangePassword();
  const deleteAccount = useDeleteAccount();
  // Deleting the account also removes its downloads from this phone unless
  // the user turns it off (R9-6); the size is shown so it's a real choice.
  const [removeDownloads, setRemoveDownloads] = useState(true);
  const uploadAvatar = useUploadAvatar();
  const removeAvatar = useRemoveAvatar();
  const user = account.data ?? null;

  const local = (user?.authSource ?? 'local') === 'local';
  const username = user?.username ?? me.data?.username ?? '';
  // Local accounts sign in with their email (stored as the username); only a
  // legacy account with a plain sign-in name keeps a separate, editable email.
  const legacyLocal = local && username !== '' && !isValidEmail(username);
  const avatarEmail = local && !legacyLocal ? username : (user?.email ?? me.data?.email ?? '');
  const savedName = user?.displayName ?? me.data?.displayName ?? '';
  const savedEmail = user?.email ?? '';

  const form = useDirty({ displayName: savedName, email: savedEmail });
  const { dirty, rebase } = form;
  useEffect(() => {
    if (!dirty) rebase({ displayName: savedName, email: savedEmail });
    // Only re-seed from the server while the form is clean.
  }, [savedName, savedEmail]);

  const emailBad = legacyLocal && form.v.email.trim() !== '' && !isValidEmail(form.v.email.trim());
  const shownName = form.v.displayName.trim() || savedName.trim() || username;

  const saveDetails = gate(async () => {
    try {
      await updateProfile.mutateAsync({
        displayName: form.v.displayName.trim(),
        ...(legacyLocal ? { email: form.v.email.trim() } : {}),
      });
      form.commit();
      toast({ message: 'Profile saved', tone: 'ok' });
    } catch (e) {
      toast({ message: accountErrorMessage(e, 'Could not save your profile.'), tone: 'err' });
    }
  });

  // ── Photo ──────────────────────────────────────────────────────────────────
  const hasPhoto = (user ? user.avatarUrl : profile.avatarUrl) != null;
  const photoBusy = uploadAvatar.isPending || removeAvatar.isPending;

  async function changePhoto() {
    const picked = await pickAvatarImage();
    if (picked.kind === 'cancelled') return;
    if (picked.kind === 'error') {
      toast({ message: picked.message, tone: 'err' });
      return;
    }
    try {
      await uploadAvatar.mutateAsync(picked.file);
      toast({ message: 'Photo updated', tone: 'ok' });
    } catch (e) {
      toast({ message: avatarErrorMessage(e, 'Could not upload your photo.'), tone: 'err' });
    }
  }

  async function removePhoto() {
    try {
      await removeAvatar.mutateAsync();
      toast({ message: 'Photo removed', tone: 'ok' });
    } catch (e) {
      toast({ message: accountErrorMessage(e, 'Could not remove your photo.'), tone: 'err' });
    }
  }

  // ── Password ───────────────────────────────────────────────────────────────
  const [cur, setCur] = useState('');
  const [n1, setN1] = useState('');
  const [n2, setN2] = useState('');
  const [curError, setCurError] = useState<string | null>(null);
  const [pwError, setPwError] = useState<string | null>(null);
  const pwReady = cur !== '' && n1.length >= MIN_PASSWORD && n1 === n2;

  async function submitPassword() {
    setCurError(null);
    setPwError(null);
    try {
      await changePassword.mutateAsync({ currentPassword: cur, newPassword: n1 });
      setCur('');
      setN1('');
      setN2('');
      toast({ message: 'Password changed. Other devices were signed out.', tone: 'ok' });
    } catch (e) {
      const status = (e as { status?: number }).status;
      const msg = accountErrorMessage(e, 'Could not change your password.');
      if (status === 403) setCurError(msg);
      else setPwError(msg);
    }
  }

  // ── Delete ─────────────────────────────────────────────────────────────────
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePw, setDeletePw] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);

  function closeDelete() {
    setDeleteOpen(false);
    setDeletePw('');
    setDeleteError(null);
  }
  async function confirmDelete() {
    setDeleteError(null);
    try {
      await deleteAccount.mutateAsync({ currentPassword: deletePw, removeDownloads });
    } catch (e) {
      setDeleteError(accountErrorMessage(e, 'Could not delete your account.'));
    }
  }

  const totpOn = (user?.totpEnabledAt ?? null) !== null;
  const loading = account.isLoading && !user;
  const failed = account.isError && !user;

  return (
    <>
      <Screen
        testID="screen-mob-account"
        title="Account"
        back={{ label: 'Settings', onPress: () => navigation.goBack() }}
        banner={
          online ? undefined : (
            <OfflineBanner message="Your account settings open again when you reconnect." />
          )
        }
        floating={
          dirty ? (
            <SaveBar
              dirty
              error={
                online ? (emailBad ? emailProblem(form.v.email.trim()) : null) : 'Reconnect to save'
              }
              saving={updateProfile.isPending}
              onDiscard={form.discard}
              onSave={() => void saveDetails()}
            />
          ) : undefined
        }
      >
        <View style={{ alignItems: 'center' }}>
          <Avatar
            email={avatarEmail}
            name={shownName || 'You'}
            size={88}
            avatarUrl={profile.avatarUrl}
            avatarLocalPath={profile.avatarLocalPath}
          />
          <Text style={[text.rowSub, { marginTop: 10, textAlign: 'center', color: t.textMuted }]}>
            {hasPhoto ? 'Your photo.' : 'Upload a photo, or we use your Gravatar.'}
          </Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
            <Button
              testID="btn-change-photo"
              label={hasPhoto ? 'Change photo' : 'Upload photo'}
              icon={ImagePlus}
              variant="secondary"
              size="sm"
              disabled={!online || removeAvatar.isPending}
              loading={uploadAvatar.isPending}
              onPress={() => void changePhoto()}
            />
            {hasPhoto ? (
              <Button
                testID="btn-remove-photo"
                label="Remove photo"
                icon={Trash2}
                variant="ghost"
                size="sm"
                disabled={!online || photoBusy}
                loading={removeAvatar.isPending}
                onPress={() => void removePhoto()}
              />
            ) : null}
          </View>
        </View>

        {!online && !user ? (
          <SettingsOfflineState />
        ) : loading ? (
          <View testID="account-loading" style={{ gap: 16, marginTop: 20 }}>
            <Skeleton variant="card" height={220} />
            <Skeleton variant="card" height={260} />
          </View>
        ) : failed ? (
          <EmptyState
            layout="screen"
            variant="err"
            icon={AlertTriangle}
            title="Couldn't load your account"
            body="The server didn't answer. Check your connection and try again."
            actionLabel="Try again"
            onAction={() => void account.refetch()}
            actionTestID="account-retry"
            testID="account-error"
          />
        ) : (
          <View style={{ gap: 20, marginTop: 20 }}>
            <Card title="Details" testID="account-details">
              <TextField
                label="Display name"
                value={form.v.displayName}
                onChangeText={(v) => form.set({ displayName: v })}
                helper="Shown across the app. Leave empty to use your email."
                autoCapitalize="words"
                autoComplete="off"
                maxLength={80}
                testID="account-display-name"
              />
              {legacyLocal ? (
                <TextField
                  label="Email"
                  value={form.v.email}
                  onChangeText={(v) => form.set({ email: v })}
                  helper="Used for your Gravatar photo."
                  error={emailBad ? emailProblem(form.v.email.trim()) : undefined}
                  keyboardType="email-address"
                  autoComplete="email"
                  testID="account-email"
                />
              ) : (
                <Field
                  label="Email"
                  hint={
                    local
                      ? 'You sign in with this, and it picks your Gravatar photo. Ask an admin to change it.'
                      : `Comes from your ${SSO_COPY[user?.authSource === 'forward_auth' ? 'forward_auth' : 'oidc']} account. Used for your Gravatar photo.`
                  }
                >
                  <View
                    testID="account-email-readonly"
                    style={{
                      minHeight: 44,
                      justifyContent: 'center',
                      paddingHorizontal: 14,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: t.border,
                      backgroundColor: t.elevated,
                    }}
                  >
                    <Text
                      numberOfLines={1}
                      style={{
                        fontFamily: fonts.mono.regular,
                        fontSize: 13.5,
                        color: t.textMuted,
                      }}
                    >
                      {local ? username : (user?.email ?? '')}
                    </Text>
                  </View>
                </Field>
              )}
            </Card>

            {local ? (
              <>
                <Card
                  title="Password"
                  desc="Changing it signs you out on your other devices."
                  testID="account-password"
                >
                  <TextField
                    label="Current password"
                    value={cur}
                    onChangeText={(v) => {
                      setCur(v);
                      setCurError(null);
                    }}
                    secureTextEntry
                    autoComplete="password"
                    error={curError ?? undefined}
                    testID="account-current-password"
                  />
                  <TextField
                    label="New password"
                    value={n1}
                    onChangeText={setN1}
                    secureTextEntry
                    autoComplete="new-password"
                    {...(n1 !== '' && n1.length < MIN_PASSWORD
                      ? { helper: `${MIN_PASSWORD - n1.length} more characters` }
                      : {})}
                    testID="account-new-password"
                  />
                  <TextField
                    label="Confirm new password"
                    value={n2}
                    onChangeText={setN2}
                    secureTextEntry
                    autoComplete="new-password"
                    {...(n2 !== '' && n2 !== n1 ? { error: "Doesn't match." } : {})}
                    testID="account-confirm-password"
                  />
                  {pwError ? (
                    <Text
                      testID="account-password-error"
                      accessibilityRole="alert"
                      style={[text.rowSub, { fontSize: 13, color: t.err }]}
                    >
                      {pwError}
                    </Text>
                  ) : null}
                  <Button
                    testID="btn-change-password"
                    label="Change password"
                    size="lg"
                    disabled={!pwReady || !online}
                    loading={changePassword.isPending}
                    onPress={() => void submitPassword()}
                  />
                </Card>

                <Card title="Two-factor authentication" testID="account-totp">
                  <View
                    style={{
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: t.border,
                      overflow: 'hidden',
                    }}
                  >
                    <ListRow
                      testID="row-mob-totp"
                      icon={totpOn ? ShieldCheck : ShieldOff}
                      tint={totpOn ? 'ok' : 'warn'}
                      label={totpOn ? 'On' : 'Off'}
                      sub={
                        totpOn
                          ? 'Codes from your authenticator app'
                          : 'Add a code from an authenticator app'
                      }
                      onPress={() => navigation.navigate('MobTotp')}
                      last
                    />
                  </View>
                </Card>
              </>
            ) : (
              <Card title="Sign-in" testID="account-sso">
                <Text style={[text.body, { fontSize: 14, color: t.textMuted }]}>
                  You sign in with{' '}
                  {SSO_COPY[user?.authSource === 'forward_auth' ? 'forward_auth' : 'oidc']}. Your
                  password and two-factor are managed there.
                </Text>
              </Card>
            )}

            <DeleteCard
              soleAdmin={user?.soleAdmin ?? false}
              local={local}
              authSource={user?.authSource ?? 'local'}
              onDelete={() => setDeleteOpen(true)}
            />
          </View>
        )}
      </Screen>

      <AdaptiveSheet
        testID="account-delete-sheet"
        open={deleteOpen}
        onClose={closeDelete}
        label="Delete account"
        avoidKeyboard
        title="Delete your account?"
        sub="This can't be undone. Your library stays for everyone else."
      >
        <View style={{ paddingHorizontal: 20, paddingBottom: 20, gap: 16 }}>
          <TextField
            label="Type your password to confirm"
            value={deletePw}
            onChangeText={(v) => {
              setDeletePw(v);
              setDeleteError(null);
            }}
            secureTextEntry
            autoComplete="password"
            error={deleteError ?? undefined}
            testID="account-delete-password"
          />
          {deleteOpen ? (
            <DeleteDownloadsChoice on={removeDownloads} onChange={setRemoveDownloads} />
          ) : null}
          <Button
            testID="btn-delete-confirm"
            label="Delete my account"
            variant="danger"
            size="lg"
            disabled={deletePw === '' || !online}
            loading={deleteAccount.isPending}
            onPress={() => void confirmDelete()}
          />
        </View>
      </AdaptiveSheet>
    </>
  );
}

function DeleteCard({
  soleAdmin,
  local,
  authSource,
  onDelete,
}: {
  soleAdmin: boolean;
  local: boolean;
  authSource: 'local' | 'oidc' | 'forward_auth';
  onDelete: () => void;
}) {
  const t = useTokens();
  if (soleAdmin) {
    return (
      <Card title="Delete account" tone="danger" testID="account-delete">
        <View
          testID="account-delete-blocked"
          style={{ borderRadius: 12, backgroundColor: t.elevated, padding: 14 }}
        >
          <Text style={[text.body, { fontSize: 13.5, color: t.textMuted }]}>
            You&apos;re the only admin, so this account can&apos;t be deleted. Make someone else an
            admin first.
          </Text>
        </View>
      </Card>
    );
  }
  if (!local) {
    return (
      <Card
        title="Delete account"
        tone="danger"
        desc={`Your account comes from ${SSO_COPY[authSource === 'forward_auth' ? 'forward_auth' : 'oidc']}, so an admin removes it in Settings > Users.`}
        testID="account-delete"
      >
        {null}
      </Card>
    );
  }
  return (
    <Card
      title="Delete account"
      tone="danger"
      desc="Removes your account, reading progress, bookmarks, goals and API keys. The library itself is not touched."
      testID="account-delete"
    >
      <Button
        testID="btn-delete-account"
        label="Delete my account"
        variant="danger"
        size="lg"
        onPress={onDelete}
      />
    </Card>
  );
}

export default MobAccount;

/** "Also remove this account's downloads (N MB)" in the delete sheet; none: nothing shown. */
function DeleteDownloadsChoice({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  const t = useTokens();
  const device = useDeviceNoun();
  const label = `Also remove this account's downloads from this ${device}`;
  const size = useQuery({
    queryKey: ['account-downloads-bytes'],
    queryFn: currentAccountDownloadsBytes,
    networkMode: 'always',
  });
  const bytes = size.data ?? 0;
  if (bytes <= 0) return null;
  return (
    <View
      testID="account-delete-downloads"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}
    >
      <Text style={{ flex: 1, fontFamily: fonts.sans.regular, fontSize: 14, color: t.text }}>
        {`${label} `}
        <Text style={{ fontFamily: fonts.mono.regular, color: t.textMuted }}>
          {formatBytes(bytes)}
        </Text>
      </Text>
      <Toggle
        testID="account-delete-downloads-toggle"
        accessibilityLabel={label}
        on={on}
        onChange={onChange}
      />
    </View>
  );
}
