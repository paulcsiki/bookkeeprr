import * as SecureStore from '@/lib/secure-storage';

const KEY = 'bookkeeprr.creds.v1';

export interface Credentials {
  serverUrl: string;
  token: string;
  refreshToken: string;
  expiresAt: string;
  certFingerprint: string | null;
  /**
   * The account these credentials sign in as, learned from GET /api/mobile/me
   * made with them (absent until then, and on credentials stored by older
   * builds). Tags offline progress so only this account ever sends it.
   */
  userId?: number;
  /**
   * This sign-in's id on this phone, kept across token refreshes (the token
   * changes, the sign-in does not). Assigned at sign-in, or on first launch
   * for credentials stored by older builds.
   */
  installId?: string;
  /**
   * The server's stable id (`server_id` from the handshake; newer servers):
   * the same at every address the server is reached by, so per-server data
   * (downloads, push, queued progress) follows the server, not the URL.
   */
  serverId?: string;
  /**
   * A refresh answered without moving `expiresAt` later: the server caps this
   * sign-in's lifetime (single sign-on accounts, 7 days), so refreshing ahead
   * of time is pointless and the user must pair again when it ends.
   */
  lifetimeCapped?: boolean;
}

export const tokenStore = {
  async save(c: Credentials): Promise<void> {
    await SecureStore.setItemAsync(KEY, JSON.stringify(c));
  },
  async load(): Promise<Credentials | null> {
    const raw = await SecureStore.getItemAsync(KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as Credentials;
    } catch {
      return null;
    }
  },
  async clear(): Promise<void> {
    await SecureStore.deleteItemAsync(KEY);
  },
};
