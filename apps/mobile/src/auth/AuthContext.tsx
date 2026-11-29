import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import { tokenStore, type Credentials } from './token-store';
import { newInstallId } from './install-id';
import { revokeOnServer } from './server-logout';
import { pushSettings } from '@/lib/pushSettings';
import type { SessionChange } from '@/state/userLocalData';
import { noteSessionExpired, takeSessionExpiry } from './sign-out-reason';
import {
  onCredentialsRotated,
  refreshSession,
  sessionEndKind,
  shouldRefreshAhead,
  tokenExpired,
} from './session-refresh';
import { isOnlineNow } from '@/state/connectivityStore';
import { clearQueue, dropUntagged } from '@/features/reader/lib/offline-queue';
import { PROFILE_STORAGE_KEY, resetProfile } from '@/state/profileStore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { sameSession, setLiveCreds } from './live-session';
import { PUBLIC_HTTP_MESSAGE, serverUrlRefusal } from '@bookkeeprr/logic';
import { toast } from '@/state/toastStore';
import { useOnboarding } from '@/state/onboardingStore';

/**
 * A saved server that the plain-http rule (MP-12) now refuses: http outside
 * the home network, saved before the rule existed. Its credentials are
 * dropped at launch and the user signs in again over https.
 */
async function refusedAtLaunch(c: Credentials): Promise<boolean> {
  // The same gate every request path uses (sign-in, pairing, the API client).
  const refusal = serverUrlRefusal(c.serverUrl);
  if (!refusal) return false;
  await tokenStore.clear().catch(() => undefined);
  // The address screen opens with it, so the user can fix it in place.
  useOnboarding.getState().setRefusedServerUrl(c.serverUrl);
  toast({
    message: refusal,
    sub:
      refusal === PUBLIC_HTTP_MESSAGE
        ? 'You were signed out because this server uses plain http. Sign in again with its https address.'
        : 'You were signed out because the saved server address is not valid. Enter it again.',
    tone: 'err',
    // It can land while the app is still loading: long enough to be read.
    durationMs: 10_000,
  });
  return true;
}

/** The account id of the cached profile (this session's /me), or null. */
async function cachedProfileId(): Promise<number | null> {
  try {
    const raw = await AsyncStorage.getItem(PROFILE_STORAGE_KEY);
    const id = raw ? (JSON.parse(raw) as { id?: unknown }).id : null;
    return typeof id === 'number' && Number.isInteger(id) ? id : null;
  } catch {
    return null;
  }
}

/** Refresh-ahead checks run at most this often. */
const AHEAD_THROTTLE_MS = 10 * 60_000;

export type AuthState =
  | { status: 'loading' }
  | { status: 'unauthenticated' }
  | { status: 'authenticated'; creds: Credentials };

export interface SignOutOptions {
  /** The server already revoked this phone's token: don't call logout. */
  serverRevoked?: boolean;
}

interface AuthActions {
  state: AuthState;
  signIn: (creds: Credentials) => Promise<void>;
  /**
   * Sign out. An explicit sign-out also revokes this phone's token on the
   * server (best effort); pass `serverRevoked` when the server already did
   * (Sign out everywhere, account deleted). A 401 / expiry sign-out never
   * calls the server.
   */
  signOut: (opts?: SignOutOptions) => Promise<void>;
  /**
   * Record which account the credentials with `token` sign in as (from a
   * /api/mobile/me made with them). Ignored when they are no longer current.
   */
  rememberUserId: (token: string, userId: number) => Promise<void>;
  /**
   * Record the server's stable id (handshake `server_id`) for the credentials
   * with `token`. Ignored when they are no longer current.
   */
  rememberServerId: (token: string, serverId: string) => Promise<void>;
}

const Ctx = createContext<AuthActions | null>(null);

export function AuthProvider({
  children,
  onSessionChange,
}: {
  children: ReactNode;
  /**
   * Called on every sign-in and sign-out, before the new state renders. The
   * app clears the whole query cache here, so nothing cached for one account
   * (its identity included) is ever shown to or used for the next.
   */
  onSessionChange?: (change: SessionChange) => void;
}) {
  const [state, setRendered] = useState<AuthState>({ status: 'loading' });
  // The live session, updated synchronously with every change (the rendered
  // `state` lags behind, and async callers like a /me answering late hold an
  // old closure).
  const live = useRef<AuthState>(state);
  const setLive = useCallback((next: AuthState) => {
    live.current = next;
    setLiveCreds(next.status === 'authenticated' ? next.creds : null);
  }, []);
  const setState = useCallback(
    (next: AuthState) => {
      setLive(next);
      setRendered(next);
    },
    [setLive],
  );
  useEffect(() => {
    tokenStore
      .load()
      .then(async (c) => {
        if (!c || (await refusedAtLaunch(c))) {
          setState({ status: 'unauthenticated' });
          return;
        }
        // Credentials stored by older builds get their install id now (a
        // refresh keeps it; it tells a refreshed token from a new sign-in).
        let creds = c;
        let changed = false;
        if (!creds.installId) {
          creds = { ...creds, installId: newInstallId() };
          changed = true;
        }
        // Credentials saved before the account id was stored: the cached
        // profile of this same session knows it, so an offline launch can
        // still scope downloads (N8-2). The profile is reset on every session
        // change, so it can't be another account's.
        if (creds.userId === undefined) {
          const id = await cachedProfileId();
          if (id !== null) {
            creds = { ...creds, userId: id };
            changed = true;
          }
        }
        if (changed) {
          try {
            await tokenStore.save(creds);
          } catch {
            /* best effort: done again next launch */
          }
        }
        setState({ status: 'authenticated', creds });
      })
      // A secure-store read failure must not brick the app on a blank loading
      // screen — fall back to unauthenticated so onboarding can render.
      .catch(() => setState({ status: 'unauthenticated' }));
  }, [setState]);
  // A refreshed pair (P-12) replaces the rendered credentials, so every client
  // and native pipeline created from them uses the new token.
  useEffect(
    () =>
      onCredentialsRotated((creds) => {
        const now = live.current;
        if (now.status === 'authenticated' && sameSession(now.creds, creds)) {
          setState({ status: 'authenticated', creds });
        }
      }),
    [setState],
  );

  // Learn something about the live credentials with `token` (the account id
  // from /me, the server id from the handshake). Checks the live session, not
  // a render's: an answer after a sign-out must not write old credentials back.
  const remember = useCallback(
    async (token: string, patch: (c: Credentials) => Credentials | null) => {
      const now = live.current;
      if (now.status !== 'authenticated') return;
      const current = now.creds;
      if (current.token !== token) return;
      const next = patch(current);
      if (next === null) return;
      try {
        await tokenStore.save(next);
      } catch {
        /* best-effort: learned again later */
      }
      const after = live.current;
      if (after.status === 'authenticated' && after.creds.token === token) {
        setState({ status: 'authenticated', creds: { ...after.creds, ...next } });
        return;
      }
      // Signed out or switched while saving: put the store back to the truth.
      try {
        if (after.status === 'authenticated') await tokenStore.save(after.creds);
        else await tokenStore.clear();
      } catch {
        /* best-effort */
      }
    },
    [setState],
  );

  const value = useMemo<AuthActions>(
    () => ({
      state,
      async signIn(signedIn) {
        // Every sign-in is a new install id (see Credentials.installId).
        // The server's stable id from the handshake the sign-in started with
        // (address screen), when the credentials don't carry one (N8-1).
        const shake = useOnboarding.getState().handshake;
        const serverId =
          signedIn.serverId ??
          (shake?.server_id &&
          useOnboarding.getState().serverUrl.replace(/\/+$/, '') ===
            signedIn.serverUrl.replace(/\/+$/, '')
            ? shake.server_id
            : undefined);
        const creds: Credentials = {
          ...signedIn,
          ...(serverId ? { serverId } : {}),
          installId: newInstallId(),
          lifetimeCapped: false,
        };
        // The new session is live before any await, so a late /me from the
        // previous session (rememberUserId) can't write or clear credentials
        // over this one while it is being saved.
        const previous = live.current;
        setLive({ status: 'authenticated', creds });
        try {
          await tokenStore.save(creds);
        } catch (err) {
          // Not signed in after all: the previous session stays the live one.
          setLive(previous);
          throw err;
        }
        // Signed in (address screen, QR, SSO or setup): a refused saved
        // server no longer needs to prefill the address screen.
        useOnboarding.getState().setRefusedServerUrl(null);
        useOnboarding.getState().setSessionEnded(null);
        // Nothing cached for the previous account (queries, profile) carries over.
        resetProfile();
        onSessionChange?.({
          kind: 'sign-in',
          serverUrl: creds.serverUrl,
          ...(creds.serverId ? { serverId: creds.serverId } : {}),
        });
        setState({ status: 'authenticated', creds });
      },
      async rememberUserId(token, userId) {
        await remember(token, (c) => (c.userId === userId ? null : { ...c, userId }));
      },
      async rememberServerId(token, serverId) {
        await remember(token, (c) => (c.serverId === serverId ? null : { ...c, serverId }));
      },
      async signOut(opts?: SignOutOptions) {
        // Progress queued offline belongs to this account: an explicit sign-out
        // drops this account's writes; a session expiry keeps them for when the
        // same user signs back in to the same server (they are never sent to
        // anyone else), but drops writes queued before the account was known.
        const ended = takeSessionExpiry();
        const expired = ended !== null;
        const was = live.current;
        const creds = was.status === 'authenticated' ? was.creds : null;
        // The sign-in reached the end of its lifetime (single sign-on phones
        // after 7 days): say so, and point at pairing again.
        if (ended === 'lifetime' && creds) {
          useOnboarding.getState().setSessionEnded(creds.serverUrl);
          toast({
            message: 'Your sign-in expired',
            sub: 'Scan a new code to sign in again.',
            tone: 'info',
            durationMs: 8_000,
          });
        }
        // Signed out from here on, before any await (see rememberUserId).
        setLive({ status: 'unauthenticated' });
        // The user chose this: revoke the token on the server too, without
        // waiting for it (onPress handlers pass an event here, hence the check).
        if (!expired && creds && opts?.serverRevoked !== true) {
          // With this install's push token, so the server also stops pushing
          // the account's notifications to it (MP6-1). Read before the session
          // reset clears the push settings.
          const push = await pushSettings.get().catch(() => null);
          void revokeOnServer(creds, push?.userOptedIn ? push.registeredToken : null);
        }
        if (expired) await dropUntagged().catch(() => undefined);
        else if (creds) {
          // This account's writes, and this server's untagged ones (made in
          // this session before its account was known).
          await clearQueue(
            {
              serverUrl: creds.serverUrl,
              userId: creds.userId ?? null,
              ...(creds.serverId ? { serverId: creds.serverId } : {}),
            },
            { untagged: true },
          ).catch(() => undefined);
        }
        await tokenStore.clear();
        resetProfile();
        onSessionChange?.({ kind: 'sign-out', expired });
        setState({ status: 'unauthenticated' });
      },
    }),
    [state, setState, setLive, onSessionChange, remember],
  );
  // Refresh ahead of expiry (P-12): at sign-in / launch and whenever the app
  // comes back to the foreground, at most every 10 minutes, while online. A
  // token already past `expiresAt` is left to the first request's 401 (which
  // refreshes once, then ends the sign-in). A refused refresh signs out.
  const signOutRef = useRef(value.signOut);
  useEffect(() => {
    signOutRef.current = value.signOut;
  });
  const installId = state.status === 'authenticated' ? state.creds.installId : undefined;
  useEffect(() => {
    if (installId === undefined) return undefined;
    let last = 0;
    let retry: ReturnType<typeof setTimeout> | null = null;
    const check = (force = false) => {
      const now = live.current;
      if (now.status !== 'authenticated' || !isOnlineNow()) return;
      const c = now.creds;
      if (tokenExpired(c) || !shouldRefreshAhead(c)) return;
      if (!force && Date.now() - last < AHEAD_THROTTLE_MS) return;
      last = Date.now();
      // Quiet: the token still works, so a 429 is not worth a toast; try
      // again once Retry-After has passed (MR2-3).
      void refreshSession(c, { quiet: true }).then((r) => {
        if (r.kind === 'transient' && r.rateLimited === true && r.retryAfterSeconds !== null) {
          if (retry !== null) clearTimeout(retry);
          retry = setTimeout(
            () => {
              retry = null;
              check(true);
            },
            r.retryAfterSeconds * 1000 + 1000,
          );
          return;
        }
        if (r.kind !== 'invalid') return;
        // Only end the sign-in this refresh was for (MR-2).
        const after = live.current;
        if (after.status !== 'authenticated' || !sameSession(after.creds, c)) return;
        noteSessionExpired(sessionEndKind(c, r));
        void signOutRef.current();
      });
    };
    check();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') check();
    });
    return () => {
      if (retry !== null) clearTimeout(retry);
      // Test doubles of AppState may hand back nothing.
      sub?.remove();
    };
  }, [installId]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthActions {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside AuthProvider');
  return v;
}
