// AsyncStorage-backed DAL for the local push opt-in state.
//
// The handshake's `push_enabled` flag tells us whether the server supports
// cloud-relayed pushes; this module remembers whether the *user* has opted
// in on this device, and stores the FCM/APNs token returned by the
// `/api/mobile/push/register` call so the UI can show the registered state
// across cold starts (and so PushService can refresh/delete it later).
//
// Schema is versioned via the storage key suffix (`/v1`). If the persisted
// blob fails to parse for any reason we fall back to defaults — push
// settings are advisory state, never a source of truth, so it's safe to
// drop a corrupted value silently.

import AsyncStorage from '@react-native-async-storage/async-storage';

/** Per account: cleared on every sign-in and sign-out (userLocalData). */
export const PUSH_SETTINGS_KEY = 'push-settings/v1';
const KEY = PUSH_SETTINGS_KEY;

/**
 * Whose opt-in this is: the server and account (and the sign-in) it was made
 * under. An expiry sign-out keeps it, so the same account signing in again on
 * the same server gets pushes back without opting in again (MP7-1).
 */
export type PushOwner = {
  serverUrl: string;
  /** The server's stable id (newer servers): another address of it matches. */
  serverId?: string;
  userId: number | null;
  installId: string | null;
};

export type PushSettings = {
  userOptedIn: boolean;
  registeredToken: string | null;
  owner?: PushOwner;
  /** When the server last accepted `registeredToken` (epoch ms, R11-1). */
  registeredAt?: number;
};

function parseOwner(raw: unknown): PushOwner | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const o = raw as Record<string, unknown>;
  if (typeof o.serverUrl !== 'string') return undefined;
  return {
    serverUrl: o.serverUrl,
    ...(typeof o.serverId === 'string' ? { serverId: o.serverId } : {}),
    userId: typeof o.userId === 'number' ? o.userId : null,
    installId: typeof o.installId === 'string' ? o.installId : null,
  };
}

const DEFAULTS: PushSettings = { userOptedIn: false, registeredToken: null };

export const pushSettings = {
  async get(): Promise<PushSettings> {
    const raw = await AsyncStorage.getItem(KEY);
    if (raw === null) return { ...DEFAULTS };
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (typeof parsed !== 'object' || parsed === null) return { ...DEFAULTS };
      const obj = parsed as Record<string, unknown>;
      const owner = parseOwner(obj.owner);
      return {
        userOptedIn: typeof obj.userOptedIn === 'boolean' ? obj.userOptedIn : false,
        registeredToken: typeof obj.registeredToken === 'string' ? obj.registeredToken : null,
        ...(owner ? { owner } : {}),
        ...(typeof obj.registeredAt === 'number' ? { registeredAt: obj.registeredAt } : {}),
      };
    } catch {
      return { ...DEFAULTS };
    }
  },
  async setEnabled(
    enabled: boolean,
    token: string | null = null,
    owner?: PushOwner,
    /** When the server accepted `token` (R11-1); left out, the next refresh registers. */
    registeredAt?: number,
  ): Promise<void> {
    const next: PushSettings = enabled
      ? {
          userOptedIn: true,
          registeredToken: token,
          ...(owner ? { owner } : {}),
          ...(token && registeredAt !== undefined ? { registeredAt } : {}),
        }
      : { userOptedIn: false, registeredToken: null };
    await AsyncStorage.setItem(KEY, JSON.stringify(next));
  },
  /**
   * The server dropped this phone's registration (a password change signs the
   * account out everywhere else and removes all its push rows): the next
   * refresh must register, not trust the last one.
   */
  async forgetRegistration(): Promise<void> {
    const s = await this.get();
    if (!s.userOptedIn) return;
    await this.setEnabled(true, s.registeredToken, s.owner);
  },
  /** Forget the opt-in entirely (explicit sign-out, another account or server). */
  async clear(): Promise<void> {
    await AsyncStorage.removeItem(KEY);
  },
};
