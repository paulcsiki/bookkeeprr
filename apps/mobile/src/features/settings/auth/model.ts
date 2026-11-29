import { untrustedProxyAdvice } from '@bookkeeprr/logic';
import { ApiError } from '@/api/client';
import {
  FORWARD_AUTH_SECRET_MASK,
  ForwardAuthValidateResult,
  type ForwardAuthConfig,
  type OidcConfig,
} from '@/api/schemas';

/** The OIDC config as the page edits it: the secret is handled on its own. */
export type OidcDraft = Omit<OidcConfig, 'clientSecret'>;
/** The reverse-proxy config as the page edits it: the shared secret is handled on its own. */
export type ForwardDraft = Omit<ForwardAuthConfig, 'secretValue' | 'secretHeaderName'> & {
  secretHeaderName: string;
};

export const EMPTY_OIDC: OidcDraft = {
  enabled: false,
  issuer: '',
  clientId: '',
  scopes: [],
  buttonLabel: '',
  usernameClaim: '',
  emailClaim: '',
  groupsClaim: '',
  allowedGroups: [],
  adminGroups: [],
  autoCreateUsers: false,
  localLoginDisabled: false,
};

export const EMPTY_FORWARD: ForwardDraft = {
  enabled: false,
  trustedProxies: [],
  userHeader: '',
  emailHeader: '',
  groupsHeader: '',
  autoCreateUsers: false,
  allowedGroups: [],
  adminGroups: [],
  secretHeaderName: '',
};

export function oidcDraft(c: OidcConfig): OidcDraft {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { clientSecret, ...rest } = c;
  return rest;
}

export function forwardDraft(c: ForwardAuthConfig): ForwardDraft {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { secretValue, ...rest } = c;
  return { ...rest, secretHeaderName: c.secretHeaderName ?? '' };
}

/** Whether the server already holds a secret (it sends it back masked). */
export const hasStoredSecret = (v: string | undefined) => v === FORWARD_AUTH_SECRET_MASK;

/** The public URL as the server wants it: an http(s) origin with no path. */
export function publicUrlProblem(v: string): string | null {
  const url = v.trim();
  if (url === '') return null;
  return /^https?:\/\/[^/\s]+\/?$/.test(url)
    ? null
    : 'Use an address like https://books.example.com (no path).';
}

export function issuerProblem(v: string): string | null {
  const issuer = v.trim();
  if (issuer === '' || issuer.startsWith('https://')) return null;
  return 'The issuer URL must start with https://';
}

export type SaveError =
  | { kind: 'invalid_cidr'; invalidCidrs: string[] }
  | { kind: 'gate'; validate: ForwardAuthValidateResult }
  | { kind: 'other'; message: string };

export function parseSaveError(e: unknown): SaveError {
  if (e instanceof ApiError && e.body && typeof e.body === 'object') {
    const body = e.body as Record<string, unknown>;
    if (body.error === 'invalid_cidr') {
      const invalidCidrs = Array.isArray(body.invalidCidrs)
        ? body.invalidCidrs.filter((c): c is string => typeof c === 'string')
        : [];
      return { kind: 'invalid_cidr', invalidCidrs };
    }
    const validate = ForwardAuthValidateResult.safeParse(e.body);
    if (validate.success) return { kind: 'gate', validate: validate.data };
    if (typeof body.message === 'string') return { kind: 'other', message: body.message };
  }
  return { kind: 'other', message: e instanceof Error ? e.message : 'Save failed' };
}

export function diagnostic(v: ForwardAuthValidateResult): string {
  const parts = [
    `peer address: ${v.peerIp ?? '-'}`,
    `trusted: ${v.peerInTrustedProxies ? 'yes' : 'no'}`,
    `user header: ${v.userHeaderPresent ? 'present' : 'missing'}`,
  ];
  if (v.secretHeaderRequired) {
    parts.push(`shared secret: ${v.secretHeaderMatches ? 'matches' : 'missing or wrong'}`);
  }
  return parts.join('  ·  ');
}

export const PEER_HINT =
  "The peer address is the machine that connected to bookkeeprr. Opened through your proxy, it must be your proxy's own address. If it is your device's address, you are not going through the proxy: do not add it to the trusted list.";

/** The untrusted-reverse-proxy warning (copy shared with the web form via @bookkeeprr/logic). */
export const proxyAdvice = untrustedProxyAdvice;
