import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import {
  Banner,
  Lead,
  OfflineBanner,
  SaveBar,
  Screen,
  Skeleton,
  toast,
  useDirty,
  type TestStatus,
} from '@/components/kit';
import {
  useForwardAuthConfig,
  useMe,
  useOidcConfig,
  useTestOidc,
  useUpdateForwardAuthConfig,
  useUpdateOidcConfig,
  useValidateForwardAuth,
} from '@/api/hooks';
import { InvalidPublicUrlError, usePublicUrl, useSavePublicUrl } from '@/api/hooks/usePublicUrl';
import { ApiError } from '@/api/client';
import { useAuth } from '@/auth/AuthContext';
import { OIDC_SECRET_SENTINEL } from '@/api/schemas';
import { ForwardAuthCard } from '@/features/settings/auth/ForwardAuthCard';
import { OidcCard } from '@/features/settings/auth/OidcCard';
import { PasswordCard } from '@/features/settings/auth/PasswordCard';
import { ServerAddressCard } from '@/features/settings/auth/ServerAddressCard';
import {
  EMPTY_FORWARD,
  EMPTY_OIDC,
  forwardDraft,
  hasStoredSecret,
  issuerProblem,
  oidcDraft,
  parseSaveError,
  publicUrlProblem,
  type SaveError,
} from '@/features/settings/auth/model';
import { SettingsQueryState } from '@/features/settings/SettingsQueryState';
import { useIsOnline } from '@/features/system/online';

function messageOf(e: unknown, fallback: string): string {
  return e instanceof ApiError ? ((e.body as { message?: string })?.message ?? fallback) : fallback;
}

/**
 * The admin side of Sign-in: one page, one save bar. The server address, the
 * password switch and OpenID Connect save through their own endpoints, so a
 * save sends every card that changed and keeps a failed card dirty.
 */
function SignInAdmin() {
  const navigation = useNavigation();
  const { state: authState } = useAuth();
  const serverUrl = authState.status === 'authenticated' ? authState.creds.serverUrl : '';
  const online = useIsOnline();
  const oidcQ = useOidcConfig();
  const fwdQ = useForwardAuthConfig();
  const urlQ = usePublicUrl();
  const saveOidc = useUpdateOidcConfig();
  const saveFwd = useUpdateForwardAuthConfig();
  const saveUrl = useSavePublicUrl();
  const testOidc = useTestOidc();
  const validateFwd = useValidateForwardAuth();

  const url = useDirty({ value: '' });
  const oidc = useDirty(EMPTY_OIDC);
  const [oidcSecret, setOidcSecret] = useState('');
  const fwd = useDirty(EMPTY_FORWARD);
  const [fwdSecret, setFwdSecret] = useState('');
  const [removeSecret, setRemoveSecret] = useState(false);
  const [saving, setSaving] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [fwdError, setFwdError] = useState<SaveError | null>(null);
  const [tested, setTested] = useState(false);

  // Take what the server has while a card is clean.
  const savedUrl = urlQ.data?.url ?? '';
  useEffect(() => {
    if (urlQ.data && !url.dirty) url.rebase({ value: savedUrl });
  }, [urlQ.data]);
  useEffect(() => {
    if (oidcQ.data && !oidc.dirty && oidcSecret === '') oidc.rebase(oidcDraft(oidcQ.data.config));
  }, [oidcQ.data]);
  useEffect(() => {
    if (fwdQ.data && !fwd.dirty && fwdSecret === '' && !removeSecret) {
      fwd.rebase(forwardDraft(fwdQ.data.config));
    }
  }, [fwdQ.data]);

  const secretStored = (oidcQ.data?.config.clientSecret ?? '') !== '';
  const fwdSecretStored = hasStoredSecret(fwdQ.data?.config.secretValue);

  const urlDirty = url.dirty;
  const oidcDirty = oidc.dirty || oidcSecret !== '';
  const fwdDirty = fwd.dirty || fwdSecret !== '' || removeSecret;
  const dirty = urlDirty || oidcDirty || fwdDirty;

  // SSO only needs a working single sign-on setup, judged on what this save
  // would store (a blank secret keeps the stored one).
  const oidcReady =
    oidc.v.enabled &&
    oidc.v.issuer.trim() !== '' &&
    oidc.v.clientId.trim() !== '' &&
    (oidcSecret !== '' || secretStored);
  const passwordOn = !(oidcReady && oidc.v.localLoginDisabled);

  const urlBad = publicUrlProblem(url.v.value);
  const issuerBad = oidc.v.enabled ? issuerProblem(oidc.v.issuer) : null;
  const blocked = urlBad
    ? 'Fix the public URL before saving'
    : issuerBad
      ? 'Fix the issuer URL before saving'
      : null;

  const effective = urlQ.data?.effective ?? '';
  // Until the server reports its address, the one this phone talks to is the best guess.
  const origin = (effective || serverUrl).replace(/\/$/, '');
  const redirectUrl = `${origin}/api/auth/oidc/callback`;

  const testStatus: TestStatus = testOidc.isPending
    ? 'busy'
    : testOidc.data?.ok === true
      ? 'ok'
      : testOidc.data?.ok === false || testOidc.isError
        ? 'fail'
        : 'idle';
  const testMessage =
    testOidc.data?.ok === true
      ? 'Discovery OK'
      : testOidc.data?.ok === false
        ? `Discovery failed: ${testOidc.data.detail ?? testOidc.data.error}`
        : 'Could not reach the server';

  async function runTest() {
    setTested(false);
    try {
      const r = await testOidc.mutateAsync({
        issuer: oidc.v.issuer.trim(),
        clientId: oidc.v.clientId.trim(),
        clientSecret: oidcSecret || OIDC_SECRET_SENTINEL,
      });
      setTested(r.ok);
    } catch {
      /* shown through testStatus */
    }
  }

  async function runValidate() {
    setFwdError(null);
    try {
      await validateFwd.mutateAsync({
        trustedProxies: fwd.v.trustedProxies,
        userHeader: fwd.v.userHeader,
        secretHeaderName: removeSecret ? '' : fwd.v.secretHeaderName,
        secretValue: removeSecret ? '' : fwdSecret,
      });
    } catch (e) {
      setFwdError({ kind: 'other', message: messageOf(e, 'Could not check this request') });
    }
  }

  async function saveAll() {
    setSaving(true);
    setUrlError(null);
    setFwdError(null);
    const failed: string[] = [];
    if (urlDirty) {
      try {
        const trimmed = url.v.value.trim();
        const res = await saveUrl.mutateAsync(trimmed === '' ? null : trimmed);
        url.rebase({ value: res.url ?? '' });
      } catch (e) {
        failed.push('Server address');
        setUrlError(
          e instanceof InvalidPublicUrlError ? e.message : 'Could not save the server address.',
        );
      }
    }
    if (oidcDirty) {
      try {
        const res = await saveOidc.mutateAsync({
          ...oidc.v,
          clientSecret: oidcSecret,
          // The server refuses password sign-in off without a working provider.
          localLoginDisabled: oidcReady && oidc.v.localLoginDisabled,
        });
        oidc.rebase(oidcDraft(res.config));
        setOidcSecret('');
      } catch (e) {
        failed.push('Sign-in');
        toast({ message: messageOf(e, 'Could not save the sign-in settings.'), tone: 'err' });
      }
    }
    if (fwdDirty) {
      try {
        const res = removeSecret
          ? await saveFwd.mutateAsync({ ...fwd.v, secretHeaderName: '', secretValue: null })
          : await saveFwd.mutateAsync({ ...fwd.v, secretValue: fwdSecret });
        // The saved config comes back with the secret masked, so typed plaintext
        // never stays in state and Remove shows at once.
        fwd.rebase(forwardDraft(res.config));
        setFwdSecret('');
        setRemoveSecret(false);
      } catch (e) {
        failed.push('Reverse-proxy sign-in');
        setFwdError(parseSaveError(e));
      }
    }
    setSaving(false);
    if (failed.length === 0) toast({ message: 'Sign-in settings saved', tone: 'ok' });
    else toast({ message: `Could not save: ${failed.join(', ')}`, tone: 'err' });
  }

  function discard() {
    url.discard();
    oidc.discard();
    fwd.discard();
    setOidcSecret('');
    setFwdSecret('');
    setRemoveSecret(false);
    setUrlError(null);
    setFwdError(null);
  }

  return (
    <Screen
      testID="screen-auth"
      title="Sign-in"
      back={{ label: 'Settings', onPress: () => navigation.goBack() }}
      banner={
        online ? undefined : (
          <OfflineBanner message="Sign-in settings open again when you reconnect." />
        )
      }
      floating={
        <SaveBar
          dirty={dirty && online}
          error={blocked}
          saving={saving}
          onDiscard={discard}
          onSave={() => void saveAll()}
        />
      }
    >
      <Lead>
        Email and password sign-in works unless you turn it off. Add single sign-on through your
        identity provider or reverse proxy.
      </Lead>
      <SettingsQueryState
        testID="auth"
        online={online}
        isLoading={oidcQ.isLoading}
        isError={oidcQ.isError}
        hasData={oidcQ.data !== undefined}
        onRetry={() => void oidcQ.refetch()}
        errorTitle="Couldn't load sign-in settings"
        skeletonHeight={300}
      >
        <View style={{ gap: 16, marginTop: 16 }}>
          {urlQ.isLoading ? (
            <Skeleton variant="card" height={140} />
          ) : urlQ.isError ? (
            <Banner
              tone="err"
              testID="url-load-error"
              action={{ label: 'Retry', onPress: () => void urlQ.refetch() }}
            >
              Couldn&apos;t load the server address.
            </Banner>
          ) : (
            <ServerAddressCard
              value={url.v.value}
              onChange={(v) => {
                setUrlError(null);
                url.set({ value: v });
              }}
              effective={urlQ.data?.effective ?? null}
              error={urlError ?? urlBad}
            />
          )}
          <PasswordCard
            passwordOn={passwordOn}
            ssoReady={oidcReady}
            onChange={(on) => oidc.set({ localLoginDisabled: !on })}
          />
          <OidcCard
            draft={oidc.v}
            set={oidc.set}
            secret={oidcSecret}
            onSecret={setOidcSecret}
            secretStored={secretStored}
            redirectUrl={redirectUrl}
            test={testStatus}
            testMessage={testMessage}
            onTest={() => void runTest()}
            tested={tested}
            offline={!online}
          />
          {fwdQ.isLoading ? (
            <Skeleton variant="card" height={220} />
          ) : fwdQ.isError ? (
            <Banner
              tone="err"
              testID="fwd-load-error"
              action={{ label: 'Retry', onPress: () => void fwdQ.refetch() }}
            >
              Couldn&apos;t load reverse-proxy sign-in.
            </Banner>
          ) : (
            <ForwardAuthCard
              draft={fwd.v}
              set={fwd.set}
              secret={fwdSecret}
              onSecret={setFwdSecret}
              secretStored={fwdSecretStored}
              removeSecret={removeSecret}
              onRemoveSecret={setRemoveSecret}
              validate={validateFwd.data ?? null}
              validating={validateFwd.isPending}
              onValidate={() => void runValidate()}
              saveError={fwdError}
              proxyWarning={fwdQ.data?.proxyWarning ?? null}
              offline={!online}
            />
          )}
        </View>
      </SettingsQueryState>
    </Screen>
  );
}

export default function AuthScreen() {
  const navigation = useNavigation();
  const me = useMe();
  // The admin subtree owns every query, so a member never calls an admin route.
  if (me.data?.role === 'admin') return <SignInAdmin />;
  return (
    <Screen
      testID="screen-auth"
      title="Sign-in"
      back={{ label: 'Settings', onPress: () => navigation.goBack() }}
    >
      {me.data !== undefined ? (
        <Banner tone="info" testID="auth-readonly-note">
          Authentication is configured by an administrator.
        </Banner>
      ) : null}
    </Screen>
  );
}
