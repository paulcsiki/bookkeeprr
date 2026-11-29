// `PushService` owns the rn-firebase messaging lifecycle on behalf of the UI.
//
// Responsibilities:
//   * `enable()` — request the OS notification permission, fetch the FCM/APNs
//     device token, POST it to the server's `/api/mobile/push/register`
//     endpoint, and persist the local opt-in flag via `pushSettings`.
//   * `disable()` — best-effort deletion of the device token and clearing of
//     the local opt-in flag.
//   * `refreshToken()` — re-register the current token when the user is
//     already opted-in (e.g. on app launch or when rn-firebase emits a token
//     rotation event).
//
// All side-effects funnel through `pushSettings` and `fetch`/messaging — the
// service holds no module-level state, so multiple instances are safe.

import { Platform } from 'react-native';
import messaging from '@react-native-firebase/messaging';
import { pushSettings } from '@/lib/pushSettings';
import { currentBearer, getLiveCreds } from '@/auth/live-session';
import { ownerOf } from './pushOwner';
import { forgetQueuedPushToken, holdQueuedPushToken } from '@/auth/server-logout';

/** A register or unregister call gives up after this (R11-1). */
export const PUSH_REQUEST_TIMEOUT_MS = 15_000;
/** An unchanged token registered this recently is not re-sent on foreground (R11-1). */
export const REREGISTER_AFTER_MS = 60 * 60 * 1000;

/** `fetch` with the push request ceiling: a hung call can't block the queue. */
async function pushFetch(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PUSH_REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export type EnableResult =
  | { kind: 'ok'; deviceId: string }
  | { kind: 'permission_denied' }
  | { kind: 'token_error'; reason: string }
  | { kind: 'server_error'; status?: number };

export type RefreshResult = EnableResult | { kind: 'not_enabled' };

export interface PushServiceOptions {
  serverUrl: string;
  accessToken: string;
  // When true, skip `messaging().requestPermission()` and treat the user as
  // having granted permission. Used exclusively by Maestro e2e flows so the
  // native permission dialog (which Maestro can't drive) doesn't block the
  // flow. Defaults to the babel-inlined value of
  // `EXPO_PUBLIC_MOBILE_E2E_PUSH_AUTOGRANT`, which is `'1'` only in dedicated
  // e2e bundles. Unit tests pass this explicitly because babel-inlined env
  // vars cannot be flipped at runtime.
  e2eAutogrant?: boolean;
}

interface RegisterResponse {
  id: string;
  registered_at?: string;
}

function platformLabel(): 'ios' | 'android' {
  return Platform.OS === 'ios' ? 'ios' : 'android';
}

async function registerWithServer(opts: PushServiceOptions, token: string): Promise<EnableResult> {
  const url = `${opts.serverUrl.replace(/\/$/, '')}/api/mobile/push/register`;
  // Queued logouts carrying this token wait while it registers (and a send
  // in progress is waited for, R10-2); a success drops it from those of this
  // same account on this server (R9-5, R10-1), only then (R11-2).
  const release = await holdQueuedPushToken(token).catch(() => () => undefined);
  try {
    const r = await postRegister(opts, url, token);
    const me = getLiveCreds();
    if (
      r.kind === 'ok' &&
      me !== null &&
      me.serverUrl === opts.serverUrl &&
      typeof me.userId === 'number'
    ) {
      await forgetQueuedPushToken(token, {
        serverUrl: me.serverUrl,
        serverId: me.serverId,
        userId: me.userId,
      }).catch(() => undefined);
    }
    return r;
  } finally {
    release();
  }
}

async function postRegister(
  opts: PushServiceOptions,
  url: string,
  token: string,
): Promise<EnableResult> {
  let res: Response;
  try {
    res = await pushFetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        // The live bearer: a token refresh may have rotated the one this
        // service was created with.
        Authorization: `Bearer ${currentBearer(opts.serverUrl, opts.accessToken)}`,
      },
      body: JSON.stringify({ device_token: token, platform: platformLabel() }),
    });
  } catch {
    return { kind: 'server_error' };
  }
  if (!res.ok) return { kind: 'server_error', status: res.status };
  let body: RegisterResponse;
  try {
    body = (await res.json()) as RegisterResponse;
  } catch {
    return { kind: 'server_error', status: res.status };
  }
  const live = getLiveCreds();
  await pushSettings.setEnabled(
    true,
    token,
    live !== null && live.serverUrl === opts.serverUrl
      ? ownerOf(live)
      : { serverUrl: opts.serverUrl, userId: null, installId: null },
    Date.now(),
  );
  return { kind: 'ok', deviceId: body.id };
}

/**
 * Push registration changes run one at a time (MP7-4): a token rotation that
 * lands while pushes are being turned off can't register the new token after
 * the opt-in was cleared, and two rotations can't interleave.
 */
let chain: Promise<unknown> = Promise.resolve();
export function serializePush<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}

/**
 * DELETE /api/mobile/push/register/{token} with the live bearer (204). Best
 * effort: errors are ignored and the local state is cleared regardless.
 */
export async function unregisterFromServer(
  serverUrl: string,
  accessToken: string,
  deviceToken: string,
): Promise<void> {
  try {
    await pushFetch(
      `${serverUrl.replace(/\/$/, '')}/api/mobile/push/register/${encodeURIComponent(deviceToken)}`,
      {
        method: 'DELETE',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${currentBearer(serverUrl, accessToken)}`,
        },
      },
    );
  } catch {
    // Unreachable: the token is deleted on the phone anyway.
  }
}

/**
 * Register a rotated FCM token for the signed-in session (MP6-2). Skipped
 * unless the user opted in on this device.
 */
export async function registerRotatedToken(
  serverUrl: string,
  accessToken: string,
  token: string,
): Promise<RefreshResult> {
  return serializePush(async () => {
    const current = await pushSettings.get();
    if (!current.userOptedIn) return { kind: 'not_enabled' } as const;
    const previous = current.registeredToken;
    if (previous === token) return { kind: 'ok', deviceId: '' } as const;
    const r = await registerWithServer({ serverUrl, accessToken }, token);
    // The old token's row would otherwise linger until a push to it fails.
    if (r.kind === 'ok' && previous) await unregisterFromServer(serverUrl, accessToken, previous);
    return r;
  });
}

const E2E_AUTOGRANT_DEFAULT = process.env.EXPO_PUBLIC_MOBILE_E2E_PUSH_AUTOGRANT === '1';

export class PushService {
  private readonly e2eAutogrant: boolean;

  constructor(private readonly opts: PushServiceOptions) {
    this.e2eAutogrant = opts.e2eAutogrant ?? E2E_AUTOGRANT_DEFAULT;
  }

  async enable(): Promise<EnableResult> {
    const m = messaging();
    const { AUTHORIZED, PROVISIONAL } = messaging.AuthorizationStatus;
    let authStatus: number;
    if (this.e2eAutogrant) {
      authStatus = AUTHORIZED;
    } else {
      try {
        authStatus = await m.requestPermission();
      } catch {
        return { kind: 'permission_denied' };
      }
    }
    if (authStatus !== AUTHORIZED && authStatus !== PROVISIONAL) {
      return { kind: 'permission_denied' };
    }

    let token: string;
    if (this.e2eAutogrant) {
      // Stub `getToken()` in e2e mode too — the dev build uses a placeholder
      // `google-services.json` (no real Firebase project), so the native call
      // throws `messaging/unknown: Please set a valid API key`.
      token = 'e2e-fcm-token';
    } else {
      try {
        token = await m.getToken();
      } catch (err) {
        return {
          kind: 'token_error',
          reason: err instanceof Error ? err.message : String(err),
        };
      }
    }

    return registerWithServer(this.opts, token);
  }

  async disable(): Promise<void> {
    await serializePush(async () => {
      // The opt-in goes first (MP7-4), so a token FCM re-issues meanwhile is
      // never registered; then unregister on the server (MP6-1) and delete
      // the token, both best effort.
      const { registeredToken } = await pushSettings.get();
      await pushSettings.setEnabled(false);
      if (registeredToken) {
        await unregisterFromServer(this.opts.serverUrl, this.opts.accessToken, registeredToken);
      }
      try {
        await messaging().deleteToken();
      } catch {
        // best effort: local state already reflects the user's choice.
      }
    });
  }

  async refreshToken(): Promise<RefreshResult> {
    return serializePush(async (): Promise<RefreshResult> => {
      const current = await pushSettings.get();
      if (!current.userOptedIn) return { kind: 'not_enabled' };
      let token: string;
      try {
        token = await messaging().getToken();
      } catch (err) {
        return {
          kind: 'token_error',
          reason: err instanceof Error ? err.message : String(err),
        };
      }
      // A foreground with the same token, registered for this sign-in less
      // than an hour ago, needs no round trip (R11-1). A rotation and a new
      // sign-in (another install id) always register.
      const live = getLiveCreds();
      if (
        token === current.registeredToken &&
        current.registeredAt !== undefined &&
        Date.now() - current.registeredAt < REREGISTER_AFTER_MS &&
        live !== null &&
        live.serverUrl === this.opts.serverUrl &&
        current.owner?.installId === (live.installId ?? null) &&
        current.owner?.installId !== null
      ) {
        return { kind: 'ok', deviceId: '' };
      }
      return registerWithServer(this.opts, token);
    });
  }
}

/**
 * Register this phone's push token again now (when opted in): after a call
 * that made the server sign the account out everywhere but kept this phone
 * signed in (its own password change, an admin resetting their own
 * password), the server removed every push row of the account, this phone's
 * too, and the hourly throttle would otherwise wait (R11-1).
 */
export async function reRegisterPushNow(): Promise<void> {
  await pushSettings.forgetRegistration().catch(() => undefined);
  const live = getLiveCreds();
  if (live === null) return;
  await new PushService({ serverUrl: live.serverUrl, accessToken: live.token })
    .refreshToken()
    .catch(() => undefined);
}
