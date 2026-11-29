import { View } from 'react-native';
import {
  Badge,
  Card,
  CodeBox,
  Field,
  SecretField,
  SwitchRow,
  TestButton,
  TextField,
} from '@/components/kit';
import type { TestStatus } from '@/components/kit';
import { Toggle } from '@/components/Toggle';
import { ChipsField } from '@/features/settings/server/ChipsField';
import { Disclosure } from '@/features/settings/server/Disclosure';
import { issuerProblem, type OidcDraft } from './model';

/**
 * "OpenID Connect" (Authentik, Authelia, Keycloak, Pocket ID and others): the
 * enable switch sits in the card header, the rest shows once it is on. The
 * client secret is stored encrypted and never read back; leaving it alone keeps
 * the stored one.
 */
export function OidcCard({
  draft,
  set,
  secret,
  onSecret,
  secretStored,
  redirectUrl,
  test,
  testMessage,
  onTest,
  tested,
  offline,
}: {
  draft: OidcDraft;
  set: (patch: Partial<OidcDraft>) => void;
  secret: string;
  onSecret: (v: string) => void;
  secretStored: boolean;
  redirectUrl: string;
  test: TestStatus;
  testMessage: string;
  onTest: () => void;
  tested: boolean;
  offline: boolean;
}) {
  const issuerErr = issuerProblem(draft.issuer);
  return (
    <Card
      testID="auth-oidc-card"
      title="OpenID Connect"
      desc="Authentik, Authelia, Keycloak, Pocket ID and others."
      action={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {draft.enabled ? (
            <Badge testID="oidc-tested" tone={tested ? 'ok' : 'neutral'}>
              {tested ? 'Tested' : 'Not tested'}
            </Badge>
          ) : null}
          <Toggle
            testID="oidc-enabled"
            accessibilityLabel="Enable OpenID Connect"
            on={draft.enabled}
            onChange={(v) => set({ enabled: v })}
          />
        </View>
      }
    >
      {draft.enabled ? (
        <>
          <Field label="Redirect URL" hint="Add this to your provider's allowed redirect URLs.">
            <CodeBox testID="oidc-redirect" value={redirectUrl} copyLabel="Copy redirect URL" />
          </Field>
          <TextField
            testID="oidc-issuer"
            label="Issuer URL"
            value={draft.issuer}
            onChangeText={(v) => set({ issuer: v })}
            keyboardType="url"
            placeholder="https://auth.example.com/application/o/app/"
            mono
            {...(issuerErr ? { error: issuerErr } : {})}
          />
          <TextField
            testID="oidc-client-id"
            label="Client ID"
            value={draft.clientId}
            onChangeText={(v) => set({ clientId: v })}
            mono
          />
          <SecretField
            testID="oidc-secret"
            label="Client secret"
            stored={secretStored}
            value={secret}
            onChangeText={onSecret}
          />
          <ChipsField
            testID="oidc-scopes"
            label="Scopes"
            value={draft.scopes}
            onChange={(v) => set({ scopes: v })}
            placeholder="Add a scope"
          />
          <TextField
            testID="oidc-button-label"
            label="Button text"
            value={draft.buttonLabel}
            onChangeText={(v) => set({ buttonLabel: v })}
            autoCapitalize="sentences"
            helper="Shown on the sign-in page."
          />
          <Disclosure
            testID="oidc-claims"
            label="Claims"
            summary={`${draft.usernameClaim} · ${draft.emailClaim} · ${draft.groupsClaim}`}
          >
            <TextField
              testID="oidc-username-claim"
              label="Username claim"
              value={draft.usernameClaim}
              onChangeText={(v) => set({ usernameClaim: v })}
              mono
              helper="Which token fields hold the username, email and groups."
            />
            <TextField
              testID="oidc-email-claim"
              label="Email claim"
              value={draft.emailClaim}
              onChangeText={(v) => set({ emailClaim: v })}
              mono
            />
            <TextField
              testID="oidc-groups-claim"
              label="Groups claim"
              value={draft.groupsClaim}
              onChangeText={(v) => set({ groupsClaim: v })}
              mono
            />
          </Disclosure>
          <ChipsField
            testID="oidc-allowed-groups"
            label="Who can sign in"
            value={draft.allowedGroups}
            onChange={(v) => set({ allowedGroups: v })}
            placeholder="Add a group"
            hint="Leave empty to allow anyone your provider lets through."
          />
          <ChipsField
            testID="oidc-admin-groups"
            label="Admin groups"
            value={draft.adminGroups}
            onChange={(v) => set({ adminGroups: v })}
            placeholder="Add a group"
            hint="Members of these groups become admins at sign-in."
          />
          <SwitchRow
            testID="oidc-auto-create"
            label="Create accounts on first sign-in"
            on={draft.autoCreateUsers}
            onChange={(v) => set({ autoCreateUsers: v })}
          />
          <TestButton
            testID="oidc-test"
            label="Test connection"
            status={test}
            disabled={
              offline || draft.issuer.trim() === '' || draft.clientId.trim() === '' || !!issuerErr
            }
            onPress={onTest}
            okMessage={testMessage}
            failMessage={testMessage}
          />
        </>
      ) : null}
    </Card>
  );
}
