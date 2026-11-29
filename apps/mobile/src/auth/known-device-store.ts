import * as SecureStore from '@/lib/secure-storage';

// The server's known-device token (apps/web/src/server/auth/known-device.ts):
// handed out after a complete sign-in on this phone and sent back on later
// sign-ins in the X-Bookkeeprr-Device header, so someone else guessing the
// password cannot lock this device out. It is not a credential (the password
// and code are still checked), but it is kept in the Keychain/Keystore and
// never logged.
//
// One slot, bound to the server it came from: it is only ever sent to that
// server, and a sign-in to another server (or as another user) replaces it.
// Signing out keeps it, so the user can sign back in while the account is
// under attack.

export const KNOWN_DEVICE_KEY = 'bookkeeprr.knownDevice.v1';

type Stored = { serverUrl: string; token: string };

function canonical(serverUrl: string): string {
  return serverUrl.trim().replace(/\/+$/, '').toLowerCase();
}

export const knownDeviceStore = {
  /** The token for this server, or null (none, another server's, unreadable). */
  async get(serverUrl: string): Promise<string | null> {
    let raw: string | null;
    try {
      raw = await SecureStore.getItemAsync(KNOWN_DEVICE_KEY);
    } catch {
      return null;
    }
    if (!raw) return null;
    try {
      const s = JSON.parse(raw) as Partial<Stored>;
      if (typeof s.token !== 'string' || typeof s.serverUrl !== 'string') return null;
      return s.serverUrl === canonical(serverUrl) ? s.token : null;
    } catch {
      return null;
    }
  },
  async save(serverUrl: string, token: string): Promise<void> {
    const value: Stored = { serverUrl: canonical(serverUrl), token };
    await SecureStore.setItemAsync(KNOWN_DEVICE_KEY, JSON.stringify(value));
  },
  async clear(): Promise<void> {
    await SecureStore.deleteItemAsync(KNOWN_DEVICE_KEY);
  },
};
