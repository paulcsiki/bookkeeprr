'use client';

import { useState } from 'react';
import {
  AlertTriangle,
  CircleCheck,
  Globe,
  Loader2,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { untrustedProxyAdvice } from '@bookkeeprr/logic';
import { Button } from '@/components/ui/button';
import {
  Chips,
  Row,
  SaveBar,
  SettingsCard,
  Toggle,
  ToggleEnd,
  inputCls,
  useDraft,
} from '@/components/settings/ui';
import { apiFetch } from '@/lib/api-fetch';
import { errorMessage, readJson } from '@/lib/api-error';
import { cn } from '@/lib/utils';

export type ForwardAuthFormConfig = {
  enabled: boolean;
  trustedProxies: string[];
  userHeader: string;
  emailHeader: string;
  groupsHeader: string;
  autoCreateUsers: boolean;
  allowedGroups: string[];
  adminGroups: string[];
  /** Optional shared-secret header the proxy must send ("" = not required). */
  secretHeaderName?: string;
  /**
   * Masked by the server when set; "" in a save keeps the stored value.
   * null (draft only) removes the saved secret and its header on save.
   */
  secretValue?: string | null;
};

type ValidateResponse = {
  ready: boolean;
  peerIp: string | null;
  clientIp: string | null;
  peerInTrustedProxies: boolean;
  userHeaderName: string;
  userHeaderPresent: boolean;
  userHeaderValue: string | null;
  secretHeaderRequired?: boolean;
  secretHeaderMatches?: boolean;
};

type ValidateError = { error: 'invalid_cidr'; invalidCidrs: string[] };

type Props = {
  initial: ForwardAuthFormConfig;
  /** A private address sent X-Forwarded-For without being a trusted proxy. */
  proxyWarning?: { peerIp: string; detectedAt: string } | null;
};

const MASK = '••••••••';

const HEADERS = [
  ['userHeader', 'User header'],
  ['emailHeader', 'Email header'],
  ['groupsHeader', 'Groups header'],
] as const;

/**
 * The draft as the server stores it, for a save reply without a config: a
 * removed secret is gone, a newly typed one is masked, "" keeps the saved one.
 */
function maskedDraft(cfg: ForwardAuthFormConfig): ForwardAuthFormConfig {
  if (cfg.secretValue === null) return { ...cfg, secretHeaderName: '', secretValue: '' };
  if ((cfg.secretValue ?? '') !== '' && cfg.secretValue !== MASK) {
    return { ...cfg, secretValue: MASK };
  }
  return cfg;
}

/** Reverse-proxy sign-in (forward-auth) card. */
export function ForwardAuthForm({ initial, proxyWarning = null }: Props): React.JSX.Element {
  const d = useDraft<ForwardAuthFormConfig>(initial);
  const cfg = d.v;
  const [saving, setSaving] = useState(false);
  const [validating, setValidating] = useState(false);
  const [validateResult, setValidateResult] = useState<ValidateResponse | null>(null);

  async function onValidate(): Promise<void> {
    setValidating(true);
    setValidateResult(null);
    try {
      const r = await apiFetch('/api/auth/forward-auth/validate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          trustedProxies: cfg.trustedProxies,
          userHeader: cfg.userHeader,
          secretHeaderName: cfg.secretHeaderName ?? '',
          secretValue: cfg.secretValue ?? '',
        }),
      });
      if (r.status === 422) {
        const body = await readJson<ValidateError>(r);
        toast.error(
          Array.isArray(body?.invalidCidrs)
            ? `Invalid CIDR(s): ${body.invalidCidrs.join(', ')}`
            : 'Some trusted proxies are not valid CIDR ranges',
        );
        return;
      }
      if (!r.ok) {
        toast.error(await errorMessage(r, 'Could not validate the connection'));
        return;
      }
      const body = await readJson<ValidateResponse>(r);
      if (body === null) {
        toast.error(`Could not validate the connection (HTTP ${r.status})`);
        return;
      }
      setValidateResult(body);
      if (body.ready) {
        toast.success('Reverse-proxy sign-in is ready');
      } else {
        toast.warning('Reverse-proxy sign-in is not ready; see the check result');
      }
    } finally {
      setValidating(false);
    }
  }

  async function save(): Promise<void> {
    setSaving(true);
    try {
      const r = await apiFetch('/api/auth/forward-auth/config', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        // The masked secret round-trips as "keep the saved value"; null
        // removes the saved secret together with its header name.
        body: JSON.stringify({
          ...cfg,
          secretValue: cfg.secretValue === MASK ? '' : (cfg.secretValue ?? ''),
          ...(cfg.secretValue === null ? { secretHeaderName: '', secretValue: null } : {}),
        }),
      });
      if (r.status === 422) {
        const body = await readJson<ValidateResponse | ValidateError>(r);
        if (body !== null && 'error' in body && body.error === 'invalid_cidr') {
          toast.error(`Invalid CIDR(s): ${(body as ValidateError).invalidCidrs.join(', ')}`);
        } else {
          toast.error(
            'Cannot turn on reverse-proxy sign-in: this request did not pass the check. Click "Validate connection" for details.',
          );
        }
        return;
      }
      if (!r.ok) {
        toast.error(await errorMessage(r, 'Could not save'));
        return;
      }
      toast.success('Reverse-proxy sign-in settings saved');
      // Take the saved config from the server: its secret comes back masked,
      // so the typed plaintext never stays in state and "Remove shared
      // secret" is offered at once.
      const saved = await readJson<{ config?: ForwardAuthFormConfig }>(r);
      d.commit(saved?.config !== undefined ? { ...cfg, ...saved.config } : maskedDraft(cfg));
    } finally {
      setSaving(false);
    }
  }

  // Turning it on needs a successful validation, so you can't lock yourself out.
  const canEnable = validateResult?.ready === true || cfg.enabled;
  // A secret is saved on the server (it comes back masked) and not yet
  // marked for removal in this draft.
  const secretSaved = d.base.secretValue === MASK;
  const removingSecret = cfg.secretValue === null;

  return (
    <>
      <SettingsCard
        title="Reverse-proxy sign-in"
        desc="Trust identity headers set by your proxy (Authelia, Authentik outpost, oauth2-proxy) when the request comes from a trusted address. Email and password sign-in stays available as a fallback."
        icon={Globe}
        right={
          <Toggle
            id="forward-auth-enabled"
            label="Enable reverse-proxy sign-in"
            on={cfg.enabled}
            disabled={!canEnable}
            onChange={(v) => d.patch({ enabled: v })}
          />
        }
      >
        {proxyWarning !== null && (
          <ProxyWarningNote peerIp={proxyWarning.peerIp} forwardAuthEnabled={cfg.enabled} />
        )}
        <Row
          label="Trusted proxies"
          help="Your reverse proxy's own address (the address it connects to bookkeeprr from), as narrow as possible. Never add your clients' ranges: anyone connecting from a listed address can sign in as any user. CIDR ranges, IPv4 or IPv6; Enter or comma adds one."
          htmlFor="trustedProxies"
          stack
        >
          <Chips
            id="trustedProxies"
            mono
            values={cfg.trustedProxies}
            onChange={(v) => d.patch({ trustedProxies: v })}
            placeholder="e.g. 10.0.0.0/8"
          />
        </Row>
        <Row label="Header names" stack>
          <div className="grid gap-3 sm:grid-cols-3">
            {HEADERS.map(([k, l]) => (
              <div key={k}>
                <label htmlFor={k} className="text-[12px] text-muted-foreground">
                  {l}
                </label>
                <input
                  id={k}
                  value={cfg[k]}
                  onChange={(e) =>
                    d.patch({ [k]: e.target.value } as Partial<ForwardAuthFormConfig>)
                  }
                  className={cn(inputCls, 'mt-1 font-mono text-[13px]')}
                />
              </div>
            ))}
          </div>
        </Row>
        <Row
          label="Shared secret (recommended)"
          help="If clients can reach bookkeeprr directly or share a network with the proxy, have the proxy send this header with a long random value. Headers are then only accepted when it matches. The value is never shown again; leave it blank to keep the saved one."
          stack
        >
          {removingSecret ? (
            <div className="flex flex-wrap items-center gap-3">
              <p className="min-w-0 flex-1 text-[13px] text-muted-foreground">
                The shared secret will be removed when you save. Headers from a trusted proxy are
                then accepted without it.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 rounded-lg px-3.5 text-[13px]"
                onClick={() =>
                  d.patch({
                    secretHeaderName: d.base.secretHeaderName,
                    secretValue: d.base.secretValue,
                  })
                }
              >
                Keep the secret
              </Button>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="secretHeaderName" className="text-[12px] text-muted-foreground">
                  Secret header
                </label>
                <input
                  id="secretHeaderName"
                  value={cfg.secretHeaderName ?? ''}
                  placeholder="e.g. X-Proxy-Secret"
                  onChange={(e) => d.patch({ secretHeaderName: e.target.value })}
                  className={cn(inputCls, 'mt-1 font-mono text-[13px]')}
                />
              </div>
              <div>
                <label htmlFor="secretValue" className="text-[12px] text-muted-foreground">
                  Secret value
                </label>
                <input
                  id="secretValue"
                  type="password"
                  autoComplete="new-password"
                  value={cfg.secretValue ?? ''}
                  onFocus={() => {
                    if (cfg.secretValue === MASK) d.patch({ secretValue: '' });
                  }}
                  onChange={(e) => d.patch({ secretValue: e.target.value })}
                  className={cn(inputCls, 'mt-1 font-mono text-[13px]')}
                />
              </div>
            </div>
          )}
          {secretSaved && !removingSecret && (
            <div className="mt-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 rounded-lg px-3.5 text-[13px]"
                onClick={() => d.patch({ secretHeaderName: '', secretValue: null })}
              >
                <Trash2 aria-hidden />
                Remove shared secret
              </Button>
            </div>
          )}
        </Row>
        <div className="px-5 py-4">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 rounded-lg px-3.5 text-[13px]"
            onClick={() => void onValidate()}
            disabled={validating}
          >
            {validating ? (
              <Loader2 className="animate-spin" aria-hidden />
            ) : (
              <ShieldCheck aria-hidden />
            )}
            {validating ? 'Validating...' : 'Validate connection'}
          </Button>
          {validateResult !== null && (
            <dl
              className={cn(
                'mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 rounded-xl border bg-sunken p-3 text-[12.5px]',
                validateResult.ready ? 'border-ok' : 'border-err',
              )}
            >
              <dt className="text-muted-foreground">Peer address</dt>
              <dd className="flex items-center gap-1.5">
                <span className="font-mono">{validateResult.peerIp ?? '(none)'}</span>
                {validateResult.peerInTrustedProxies ? (
                  <span className="inline-flex items-center gap-1 text-ok">
                    <CircleCheck className="size-3.5" aria-hidden /> in the trusted list
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-err">
                    <XCircle className="size-3.5" aria-hidden /> not in the trusted list
                  </span>
                )}
              </dd>
              <dt className="text-muted-foreground">User header value</dt>
              <dd className="font-mono">{validateResult.userHeaderValue ?? '(absent)'}</dd>
              {validateResult.secretHeaderRequired === true && (
                <>
                  <dt className="text-muted-foreground">Shared secret</dt>
                  <dd className={validateResult.secretHeaderMatches ? 'text-ok' : 'text-err'}>
                    {validateResult.secretHeaderMatches ? 'matches' : 'missing or wrong'}
                  </dd>
                </>
              )}
            </dl>
          )}
          {validateResult !== null && (
            <p className="mt-2 text-[12.5px] text-muted-foreground">
              The peer address is the machine that connected to bookkeeprr. Opened through your
              proxy, it must be the proxy&apos;s own address. If it is your device&apos;s address,
              you are not going through the proxy: do not add it to the trusted list.
            </p>
          )}
          <p className="mt-2 text-[12.5px] text-muted-foreground">
            You can only turn this on after a successful check, so you can't lock yourself out.
          </p>
        </div>
        <Row
          label="Who can sign in"
          help="Leave empty to allow any user with a valid header."
          htmlFor="fwdAllowedGroups"
          stack
        >
          <Chips
            id="fwdAllowedGroups"
            values={cfg.allowedGroups}
            onChange={(v) => d.patch({ allowedGroups: v })}
            placeholder="Add a group"
          />
        </Row>
        <Row
          label="Admin groups"
          help="Members of these groups become admins at sign-in."
          htmlFor="fwdAdminGroups"
          stack
        >
          <Chips
            id="fwdAdminGroups"
            values={cfg.adminGroups}
            onChange={(v) => d.patch({ adminGroups: v })}
            placeholder="Add a group"
          />
        </Row>
        <Row label="Create accounts on first sign-in" htmlFor="fwd-autocreate">
          <ToggleEnd
            id="fwd-autocreate"
            label="Create accounts for new reverse-proxy sign-in users"
            on={cfg.autoCreateUsers}
            onChange={(v) => d.patch({ autoCreateUsers: v })}
          />
        </Row>
      </SettingsCard>
      <SaveBar dirty={d.dirty} saving={saving} onDiscard={d.reset} onSave={() => void save()} />
    </>
  );
}

/** The untrusted-reverse-proxy note (copy shared with mobile via @bookkeeprr/logic). */
function ProxyWarningNote({
  peerIp,
  forwardAuthEnabled,
}: {
  peerIp: string;
  forwardAuthEnabled: boolean;
}): React.JSX.Element {
  const advice = untrustedProxyAdvice({ peerIp, forwardAuthEnabled });
  return (
    <div className="px-5 py-4">
      <div
        role="note"
        data-testid="untrusted-proxy-warning"
        className="flex items-start gap-2.5 rounded-xl bg-warn p-3 text-[12.5px] text-warn-foreground"
      >
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
        <div className="space-y-1">
          <p className="font-semibold">{advice.title}.</p>
          <p>{advice.body}</p>
          <p>{advice.fix}</p>
          <p>{advice.forwardAuth}</p>
          {advice.forwardAuthRisk !== null && (
            <div data-testid="untrusted-proxy-forward-auth-risk" className="pt-1">
              <p className="font-semibold">{advice.forwardAuthRiskTitle}.</p>
              <p>{advice.forwardAuthRisk}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
