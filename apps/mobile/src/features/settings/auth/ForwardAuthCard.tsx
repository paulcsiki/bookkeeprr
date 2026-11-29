import { Text, View } from 'react-native';
import { Globe } from 'lucide-react-native';
import { Banner, Button, Card, SecretField, SwitchRow, TextField } from '@/components/kit';
import { Toggle } from '@/components/Toggle';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import type { ForwardAuthValidateResult } from '@/api/schemas';
import { ChipsField } from '@/features/settings/server/ChipsField';
import { Disclosure } from '@/features/settings/server/Disclosure';
import { PEER_HINT, diagnostic, proxyAdvice, type ForwardDraft, type SaveError } from './model';

function Row({ label, children, testID }: { label: string; children: string; testID?: string }) {
  const t = useTokens();
  return (
    <View testID={testID} style={{ flexDirection: 'row', gap: 12 }}>
      <Text
        style={{ width: 120, fontFamily: fonts.sans.regular, fontSize: 13, color: t.textMuted }}
      >
        {label}
      </Text>
      <Text
        selectable
        style={{ flex: 1, fontFamily: fonts.mono.regular, fontSize: 12.5, color: t.text }}
      >
        {children}
      </Text>
    </View>
  );
}

/**
 * "Reverse-proxy headers": trust the identity headers an auth proxy (Authelia,
 * an Authentik outpost, oauth2-proxy) sends, but only from a trusted address.
 * The switch stays locked until "Check this request" shows the proxy and its
 * user header are wired up, so nobody locks themselves out. Beyond the design,
 * this keeps the optional shared-secret header and the untrusted-proxy warning
 * (part of the forward-auth hardening).
 */
export function ForwardAuthCard({
  draft,
  set,
  secret,
  onSecret,
  secretStored,
  removeSecret,
  onRemoveSecret,
  validate,
  validating,
  onValidate,
  saveError,
  proxyWarning,
  offline,
}: {
  draft: ForwardDraft;
  set: (patch: Partial<ForwardDraft>) => void;
  secret: string;
  onSecret: (v: string) => void;
  secretStored: boolean;
  removeSecret: boolean;
  onRemoveSecret: (remove: boolean) => void;
  validate: ForwardAuthValidateResult | null;
  validating: boolean;
  onValidate: () => void;
  saveError: SaveError | null;
  proxyWarning: { peerIp: string } | null;
  offline: boolean;
}) {
  const t = useTokens();
  // Turning it off is always allowed; turning it on needs a successful check.
  const locked = !draft.enabled && validate?.ready !== true;
  const advice = proxyWarning
    ? proxyAdvice({ peerIp: proxyWarning.peerIp, forwardAuthEnabled: draft.enabled })
    : null;
  return (
    <Card
      testID="auth-forward-card"
      title="Reverse-proxy headers"
      desc="Trust identity headers from your proxy (Authelia, Authentik outpost, oauth2-proxy) when the request comes from a trusted address."
      action={
        <View style={{ opacity: locked ? 0.4 : 1 }} pointerEvents={locked ? 'none' : 'auto'}>
          <Toggle
            testID="fwd-enabled"
            accessibilityLabel="Enable reverse-proxy sign-in"
            on={draft.enabled}
            onChange={(v) => {
              if (!locked) set({ enabled: v });
            }}
          />
        </View>
      }
    >
      {advice ? (
        <>
          <Banner tone="warn" title={advice.title} testID="fwd-proxy-warning">
            {`${advice.body}\n\n${advice.fix}\n\n${advice.forwardAuth}`}
          </Banner>
          {advice.forwardAuthRisk !== null ? (
            <Banner
              tone="err"
              testID="fwd-proxy-forward-auth-risk"
              {...(advice.forwardAuthRiskTitle !== null
                ? { title: advice.forwardAuthRiskTitle }
                : {})}
            >
              {advice.forwardAuthRisk}
            </Banner>
          ) : null}
        </>
      ) : null}
      <ChipsField
        testID="fwd-trusted-proxies"
        label="Trusted proxies"
        value={draft.trustedProxies}
        onChange={(v) => set({ trustedProxies: v })}
        placeholder="e.g. 10.0.0.0/8"
        hint="Your proxy's own address, as narrow as possible (CIDR, IPv4 or IPv6). Never your clients' ranges: anyone connecting from a listed address can sign in as any user."
      />
      <Disclosure
        testID="fwd-headers"
        label="Header names"
        summary={`${draft.userHeader} · ${draft.emailHeader}`}
      >
        <TextField
          testID="fwd-user-header"
          label="User header"
          value={draft.userHeader}
          onChangeText={(v) => set({ userHeader: v })}
          mono
        />
        <TextField
          testID="fwd-email-header"
          label="Email header"
          value={draft.emailHeader}
          onChangeText={(v) => set({ emailHeader: v })}
          mono
        />
        <TextField
          testID="fwd-groups-header"
          label="Groups header"
          value={draft.groupsHeader}
          onChangeText={(v) => set({ groupsHeader: v })}
          mono
        />
      </Disclosure>
      {removeSecret ? (
        <>
          <Banner tone="info" testID="fwd-secret-removing">
            The shared secret will be removed when you save. Headers from a trusted proxy are then
            accepted without it.
          </Banner>
          <Button
            testID="fwd-secret-keep"
            label="Keep the secret"
            variant="secondary"
            onPress={() => onRemoveSecret(false)}
          />
        </>
      ) : (
        <>
          <TextField
            testID="fwd-secret-header"
            label="Shared secret header (recommended)"
            placeholder="e.g. X-Proxy-Secret"
            value={draft.secretHeaderName}
            onChangeText={(v) => set({ secretHeaderName: v })}
            mono
            helper="If clients can reach bookkeeprr directly or share a network with the proxy, have the proxy send this header too."
          />
          <SecretField
            testID="fwd-secret-value"
            label="Shared secret value"
            stored={secretStored}
            value={secret}
            onChangeText={onSecret}
          />
          {secretStored ? (
            <Button
              testID="fwd-secret-remove"
              label="Remove shared secret"
              variant="secondary"
              onPress={() => onRemoveSecret(true)}
            />
          ) : null}
        </>
      )}
      <Button
        testID="fwd-validate"
        label={validating ? 'Checking…' : 'Check this request'}
        icon={Globe}
        variant="secondary"
        loading={validating}
        disabled={offline}
        onPress={onValidate}
      />
      {validate ? (
        <View
          testID="fwd-validate-result"
          style={{ gap: 8, padding: 12, borderRadius: 12, backgroundColor: t.sunken }}
        >
          <Text
            style={{
              fontFamily: fonts.sans.semibold,
              fontSize: 13.5,
              color: validate.ready ? t.ok : t.err,
            }}
          >
            {validate.ready
              ? 'Reverse-proxy sign-in is ready'
              : 'Reverse-proxy sign-in is not ready'}
          </Text>
          <Row label="Peer address">{validate.peerIp ?? '-'}</Row>
          <Row label="Trusted proxy">
            {validate.peerInTrustedProxies ? 'trusted' : 'not trusted'}
          </Row>
          <Row label={validate.userHeaderName}>
            {validate.userHeaderPresent ? (validate.userHeaderValue ?? 'present') : '(absent)'}
          </Row>
          {validate.secretHeaderRequired ? (
            <Row label="Shared secret">
              {validate.secretHeaderMatches ? 'matches' : 'missing or wrong'}
            </Row>
          ) : null}
        </View>
      ) : null}
      {validate ? (
        <Text testID="fwd-peer-hint" style={[text.rowSub, { color: t.textMuted }]}>
          {PEER_HINT}
        </Text>
      ) : (
        <Text style={[text.rowSub, { color: t.textMuted }]}>
          You can only turn this on after a successful check, so you can&apos;t lock yourself out.
        </Text>
      )}
      {saveError?.kind === 'invalid_cidr' ? (
        <Banner tone="err" title="Invalid CIDR" testID="fwd-save-error">
          {saveError.invalidCidrs.length
            ? saveError.invalidCidrs.join(', ')
            : 'One or more trusted proxies are not valid CIDR ranges.'}
        </Banner>
      ) : null}
      {saveError?.kind === 'gate' ? (
        <Banner tone="err" title="Cannot turn on reverse-proxy sign-in" testID="fwd-save-error">
          {diagnostic(saveError.validate)}
        </Banner>
      ) : null}
      {saveError?.kind === 'other' ? (
        <Banner tone="err" testID="fwd-save-error">
          {saveError.message}
        </Banner>
      ) : null}
      {draft.enabled ? (
        <>
          <ChipsField
            testID="fwd-allowed-groups"
            label="Who can sign in"
            value={draft.allowedGroups}
            onChange={(v) => set({ allowedGroups: v })}
            placeholder="Add a group"
            hint="Leave empty to allow any user with a valid header."
          />
          <ChipsField
            testID="fwd-admin-groups"
            label="Admin groups"
            value={draft.adminGroups}
            onChange={(v) => set({ adminGroups: v })}
            placeholder="Add a group"
          />
          <SwitchRow
            testID="fwd-auto-create"
            label="Create accounts on first sign-in"
            on={draft.autoCreateUsers}
            onChange={(v) => set({ autoCreateUsers: v })}
          />
        </>
      ) : null}
    </Card>
  );
}
