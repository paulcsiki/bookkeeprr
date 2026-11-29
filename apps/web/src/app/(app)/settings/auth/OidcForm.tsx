'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, Fingerprint, Lock } from 'lucide-react';
import { toast } from 'sonner';
import {
  Chips,
  Conn,
  CopyField,
  Row,
  SaveBar,
  Secret,
  SettingsCard,
  TestButton,
  TextIn,
  Toggle,
  ToggleEnd,
  inputCls,
  useConnCheck,
  useDraft,
} from '@/components/settings/ui';
import { apiFetch } from '@/lib/api-fetch';
import { readJson } from '@/lib/api-error';
import { cn } from '@/lib/utils';

export type OidcFormConfig = {
  enabled: boolean;
  issuer: string;
  clientId: string;
  clientSecret: string;
  scopes: string[];
  buttonLabel: string;
  usernameClaim: string;
  emailClaim: string;
  groupsClaim: string;
  allowedGroups: string[];
  adminGroups: string[];
  autoCreateUsers: boolean;
  /** SSO only: password sign-in turned off (only effective while OIDC is configured). */
  localLoginDisabled: boolean;
};

type Props = {
  initial: OidcFormConfig;
  /** BOOKKEEPRR_ALLOW_LOCAL_LOGIN is set: password sign-in is forced back on. */
  localLoginForcedOn?: boolean;
};

const MASK = '••••••••';

const CLAIMS = [
  ['usernameClaim', 'Username'],
  ['emailClaim', 'Email'],
  ['groupsClaim', 'Groups'],
] as const;

/**
 * Password sign-in (SSO only) and OpenID Connect cards. One draft and one
 * save bar: both cards save through PATCH /api/auth/oidc/config.
 */
export function OidcForm({ initial, localLoginForcedOn = false }: Props): React.JSX.Element {
  const d = useDraft<OidcFormConfig>(initial);
  const cfg = d.v;
  // A new client secret; '' keeps the stored one.
  const [secretInput, setSecretInput] = useState('');
  const [saving, setSaving] = useState(false);
  // The callback is built from the host the browser hits, so the current
  // origin is exactly what the provider must allow. Set after mount to keep
  // server and client markup identical.
  const [redirectUrl, setRedirectUrl] = useState('');
  useEffect(() => {
    setRedirectUrl(`${window.location.origin}/api/auth/oidc/callback`);
  }, []);

  const dirty = d.dirty || secretInput.length > 0;
  const secretStored = cfg.clientSecret.length > 0;

  // SSO only needs a working single sign-on setup, judged on what this save
  // would store (a blank secret keeps the stored one).
  const oidcConfigured =
    cfg.enabled &&
    cfg.issuer.trim().length > 0 &&
    cfg.clientId.trim().length > 0 &&
    (secretInput.length > 0 || secretStored);
  const passwordSignIn = !(oidcConfigured && cfg.localLoginDisabled);

  async function test(): Promise<string> {
    if (cfg.issuer.length === 0 || cfg.clientId.length === 0) {
      toast.error('Set Issuer URL and Client ID first');
      throw new Error('Set Issuer URL and Client ID first');
    }
    const r = await apiFetch('/api/auth/oidc/test', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        issuer: cfg.issuer,
        clientId: cfg.clientId,
        clientSecret: secretInput.length > 0 ? secretInput : MASK,
      }),
    });
    const body = await readJson<{ ok?: boolean; error?: unknown; issuer?: string }>(r);
    if (body?.ok === true) {
      toast.success(`Discovery OK, issuer: ${body.issuer}`);
      return 'Discovery OK';
    }
    const why =
      typeof body?.error === 'string' ? body.error : body === null ? `HTTP ${r.status}` : 'unknown';
    toast.error(`Discovery failed: ${why}`);
    throw new Error(`Discovery failed: ${why}`);
  }

  // Off until a saved provider exists; never auto-checked (a test run sets it).
  const conn = useConnCheck(cfg.enabled && d.base.enabled && d.base.issuer.length > 0, undefined, {
    auto: false,
  });

  async function save(): Promise<void> {
    setSaving(true);
    try {
      const body: Partial<OidcFormConfig> = { ...cfg };
      body.clientSecret = secretInput;
      // The server refuses SSO only without a configured provider.
      body.localLoginDisabled = oidcConfigured && cfg.localLoginDisabled;
      const r = await apiFetch('/api/auth/oidc/config', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { message?: string };
        toast.error(j.message ?? `Could not save the OIDC settings (HTTP ${r.status}).`);
        return;
      }
      toast.success('OIDC settings saved');
      // Re-baseline so the form is clean again. If a new secret was entered it
      // is now stored, so the masked sentinel reflects "a secret exists".
      d.commit({
        ...cfg,
        clientSecret: secretInput.length > 0 ? MASK : cfg.clientSecret,
        localLoginDisabled: oidcConfigured && cfg.localLoginDisabled,
      });
      setSecretInput('');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <SettingsCard
        title="Email and password"
        desc="Works alongside single sign-on unless you turn it off here."
        icon={Lock}
      >
        <Row
          label="Password sign-in"
          htmlFor="password-sign-in"
          help={
            oidcConfigured
              ? 'Turn off to make single sign-on the only way to sign in (SSO only).'
              : 'Set up single sign-on before turning password sign-in off.'
          }
        >
          <ToggleEnd
            id="password-sign-in"
            label="Password sign-in"
            on={passwordSignIn}
            disabled={!oidcConfigured}
            onChange={(on) => d.patch({ localLoginDisabled: !on })}
          />
        </Row>
        {!passwordSignIn && (
          <div className="px-5 py-4">
            <div
              role="note"
              className="flex items-start gap-2.5 rounded-xl bg-warn p-3 text-[12.5px] text-warn-foreground"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <div className="space-y-1">
                <p className="font-semibold">Only single sign-on can sign in.</p>
                <p>
                  The sign-in page shows just the single sign-on button and the password sign-in API
                  is refused. QR sign-in, API keys and reverse-proxy sign-in keep working. If your
                  identity provider breaks, set{' '}
                  <code className="font-mono">BOOKKEEPRR_ALLOW_LOCAL_LOGIN=1</code> on the server
                  and restart it to turn password sign-in back on.
                </p>
              </div>
            </div>
          </div>
        )}
        {localLoginForcedOn && cfg.localLoginDisabled && oidcConfigured && (
          <p className="px-5 py-3 text-[12.5px] text-muted-foreground">
            <code className="font-mono">BOOKKEEPRR_ALLOW_LOCAL_LOGIN</code> is set on this server,
            so password sign-in stays on until it is removed.
          </p>
        )}
      </SettingsCard>

      <SettingsCard
        title="Single sign-on"
        desc="OpenID Connect: Authentik, Authelia, Keycloak, Pocket ID and others."
        icon={Fingerprint}
        right={
          <>
            {cfg.enabled && <Conn state={conn.state} word={conn.word} detail={conn.detail} />}
            <Toggle
              id="oidc-enabled"
              label="Enable single sign-on"
              on={cfg.enabled}
              onChange={(v) => d.patch({ enabled: v })}
            />
          </>
        }
      >
        {cfg.enabled && (
          <>
            <Row label="Redirect URL" help="Add this to your provider's allowed redirect URLs.">
              <CopyField
                value={redirectUrl}
                label="Copy redirect URL"
                onCopy={() => toast.success('Redirect URL copied')}
              />
            </Row>
            <Row label="Issuer URL" htmlFor="issuer">
              <TextIn
                id="issuer"
                mono
                value={cfg.issuer}
                onChange={(v) => d.patch({ issuer: v })}
                placeholder="https://auth.example.com/application/o/bookkeeprr/"
              />
            </Row>
            <Row label="Client ID" htmlFor="clientId">
              <TextIn
                id="clientId"
                mono
                value={cfg.clientId}
                onChange={(v) => d.patch({ clientId: v })}
              />
            </Row>
            <Row label="Client secret" htmlFor="clientSecret">
              <Secret
                id="clientSecret"
                label="Client secret"
                stored={secretStored}
                value={secretInput}
                onChange={setSecretInput}
              />
            </Row>
            <Row label="Scopes" htmlFor="scopes" stack>
              <Chips
                id="scopes"
                mono
                values={cfg.scopes}
                onChange={(v) => d.patch({ scopes: v })}
                placeholder="Add a scope"
              />
            </Row>
            <Row label="Button text" help="Shown on the sign-in page." htmlFor="buttonLabel">
              <TextIn
                id="buttonLabel"
                value={cfg.buttonLabel}
                onChange={(v) => d.patch({ buttonLabel: v })}
              />
            </Row>
            <Row
              label="Claims"
              help="Which token fields hold the username, email and groups."
              stack
            >
              <div className="grid gap-3 sm:grid-cols-3">
                {CLAIMS.map(([k, l]) => (
                  <label key={k} className="block">
                    <span className="text-[12px] text-muted-foreground">{l} claim</span>
                    <input
                      id={k}
                      value={cfg[k]}
                      onChange={(e) => d.patch({ [k]: e.target.value } as Partial<OidcFormConfig>)}
                      className={cn(inputCls, 'mt-1 font-mono text-[13px]')}
                    />
                  </label>
                ))}
              </div>
            </Row>
            <Row
              label="Who can sign in"
              help="Leave empty to allow anyone your provider lets through."
              htmlFor="allowedGroups"
              stack
            >
              <Chips
                id="allowedGroups"
                values={cfg.allowedGroups}
                onChange={(v) => d.patch({ allowedGroups: v })}
                placeholder="Add a group"
              />
            </Row>
            <Row
              label="Admin groups"
              help="Members of these groups become admins at sign-in."
              htmlFor="adminGroups"
              stack
            >
              <Chips
                id="adminGroups"
                values={cfg.adminGroups}
                onChange={(v) => d.patch({ adminGroups: v })}
                placeholder="Add a group"
              />
            </Row>
            <Row label="Create accounts on first sign-in" htmlFor="oidc-autocreate">
              <ToggleEnd
                id="oidc-autocreate"
                label="Auto-create OIDC users"
                on={cfg.autoCreateUsers}
                onChange={(v) => d.patch({ autoCreateUsers: v })}
              />
            </Row>
            <div className="px-5 py-4">
              <TestButton onTest={test} okText="Discovery OK" onState={conn.onState} />
            </div>
          </>
        )}
      </SettingsCard>

      <SaveBar
        dirty={dirty}
        saving={saving}
        onDiscard={() => {
          d.reset();
          setSecretInput('');
        }}
        onSave={() => void save()}
      />
    </>
  );
}
