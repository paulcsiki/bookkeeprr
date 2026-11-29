import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking } from 'react-native';
import InAppBrowser from 'react-native-inappbrowser-reborn';
import { buildLoginUrl, buildSsoUrl, exchangeCode, exchangeErrorMessage } from './browser-handoff';
import { parseCallback } from './deep-link';
import type { Credentials } from './token-store';

const CALLBACK = 'bookkeeprr://auth/callback';
/** Fixed code the server's env-gated e2e bypass trades for a token. */
const E2E_BYPASS_CODE = 'e2e-bypass-code';

export type BrowserSignInKind = 'sso' | 'proxy';

/**
 * Sign in through the system's in-app browser (ASWebAuthenticationSession /
 * Custom Tabs). Only single sign-on and reverse-proxy (forward-auth) sign-in
 * use it; password, two-factor and QR sign-in are native and never open a
 * browser.
 *
 * `sso` opens `/api/auth/oidc/start?return_to=...` (straight to the IdP);
 * `proxy` opens `/login?return_to=...` (the proxy authenticates first). Either
 * way the server ends on `bookkeeprr://auth/callback?exchange=<code>`, which
 * can arrive as the session's result URL (iOS) or as a deep link (Android
 * Custom Tabs). Whichever lands first wins; the code is redeemed once.
 */
export function useBrowserSignIn({
  serverUrl,
  certFingerprint,
  onSignedIn,
}: {
  serverUrl: string;
  certFingerprint: string | null;
  onSignedIn: (creds: Credentials) => Promise<void>;
}) {
  const [busy, setBusy] = useState<BrowserSignInKind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const handledRef = useRef(false);
  const activeRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const complete = useCallback(
    async (rawUrl: string): Promise<boolean> => {
      if (handledRef.current) return true;
      const parsed = parseCallback(rawUrl);
      if (!parsed.ok) return false;
      handledRef.current = true;
      try {
        const creds = await exchangeCode(serverUrl, parsed.exchangeCode, certFingerprint);
        await onSignedIn(creds);
      } catch (e: unknown) {
        handledRef.current = false;
        if (mountedRef.current) setError(exchangeErrorMessage(e));
      }
      return true;
    },
    [serverUrl, certFingerprint, onSignedIn],
  );

  // Deep-link channel (Android delivers the redirect here).
  useEffect(() => {
    const sub = Linking.addEventListener('url', ({ url }) => {
      if (activeRef.current) void complete(url);
    });
    return () => sub.remove();
  }, [complete]);

  const start = useCallback(
    async (kind: BrowserSignInKind): Promise<void> => {
      handledRef.current = false;
      activeRef.current = true;
      setError(null);
      setBusy(kind);
      try {
        if (process.env.EXPO_PUBLIC_MOBILE_E2E_AUTOAUTH === '1') {
          await complete(`${CALLBACK}?exchange=${E2E_BYPASS_CODE}`);
          return;
        }
        if (!(await InAppBrowser.isAvailable())) {
          setError("This device can't open a secure browser for sign-in.");
          return;
        }
        const url = kind === 'sso' ? buildSsoUrl(serverUrl) : buildLoginUrl(serverUrl);
        const result = await InAppBrowser.openAuth(url, CALLBACK, {
          showTitle: false,
          enableUrlBarHiding: true,
          enableDefaultShare: false,
          ephemeralWebSession: true,
        });
        if (result.type === 'success' && result.url) {
          const handled = await complete(result.url);
          if (!handled && !handledRef.current) setError("The sign-in reply wasn't recognised.");
          return;
        }
        // Closed without a URL: on Android the deep link usually completes it.
        // Give it a moment before calling it cancelled.
        await new Promise((r) => setTimeout(r, 600));
        if (!handledRef.current && mountedRef.current) setError('Sign-in was cancelled.');
      } catch (e: unknown) {
        if (!handledRef.current && mountedRef.current) {
          setError(e instanceof Error ? e.message : 'Sign-in failed. Try again.');
        }
      } finally {
        activeRef.current = false;
        if (mountedRef.current) setBusy(null);
      }
    },
    [serverUrl, complete],
  );

  return { start, busy, error, clearError: () => setError(null) };
}
