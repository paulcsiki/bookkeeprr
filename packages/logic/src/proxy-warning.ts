/**
 * Copy for the "your reverse proxy is not trusted" warning: the web and mobile
 * reverse-proxy sign-in settings and the server log all use these words.
 *
 * The fix it recommends is BOOKKEEPRR_TRUSTED_PROXIES, which only lets
 * bookkeeprr read the client address the proxy forwards. The forward-auth
 * "Trusted proxies" list also trusts the identity headers (Remote-User) from
 * those addresses, so it is only mentioned for a proxy that really signs
 * users in, and with forward-auth on the admin is told plainly that an
 * address there can sign in as anyone.
 */

export type UntrustedProxyAdviceInput = {
  /** The TCP peer that sent X-Forwarded-For without being trusted. */
  peerIp: string;
  /** Whether reverse-proxy (forward-auth) sign-in is turned on. */
  forwardAuthEnabled: boolean;
};

export type UntrustedProxyAdvice = {
  title: string;
  /** What was seen and why it matters. */
  body: string;
  /** The recommended fix. */
  fix: string;
  /** When to use forward-auth Trusted proxies instead. */
  forwardAuth: string;
  /** Forward-auth is on: what adding the address there would allow. Null otherwise. */
  forwardAuthRisk: string | null;
  /** Heading for forwardAuthRisk (null with it). */
  forwardAuthRiskTitle: string | null;
};

export function untrustedProxyAdvice({
  peerIp,
  forwardAuthEnabled,
}: UntrustedProxyAdviceInput): UntrustedProxyAdvice {
  return {
    title: 'Your reverse proxy is not trusted',
    body:
      `Requests from ${peerIp} carry X-Forwarded-For, but that address is not a trusted ` +
      'proxy, so every client behind it shares one IP for sign-in limits, the audit log ' +
      'and sessions. Check that it really is your reverse proxy first: any device on your ' +
      'network can send that header.',
    fix:
      `If it is, set BOOKKEEPRR_TRUSTED_PROXIES=${peerIp} on the server. That only lets ` +
      'bookkeeprr read the client address the proxy forwards; it trusts nothing else.',
    forwardAuth:
      'Add it to the reverse-proxy sign-in Trusted proxies only if this proxy also signs ' +
      'users in: addresses there are trusted to say who the user is.',
    forwardAuthRisk: forwardAuthEnabled
      ? `Reverse-proxy sign-in is on: adding ${peerIp} to Trusted proxies lets anything connecting ` +
        'from that address sign in as any user by sending the user header. If you do, set ' +
        'a shared secret header so a request must also carry the secret your proxy adds.'
      : null,
    forwardAuthRiskTitle: forwardAuthEnabled ? 'Trusting this proxy lets it sign anyone in' : null,
  };
}

/** The same advice as one line for the server log (written once per address). */
export function untrustedProxyLogMessage(peerIp: string): string {
  const a = untrustedProxyAdvice({ peerIp, forwardAuthEnabled: false });
  return `${a.title}. ${a.body} ${a.fix} ${a.forwardAuth}`;
}
