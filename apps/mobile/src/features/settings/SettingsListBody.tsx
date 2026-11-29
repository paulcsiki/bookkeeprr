import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ChevronRight, LogOut } from 'lucide-react-native';
import { AdaptiveSheet, Avatar, Badge, Button, ListGroup, ListRow } from '@/components/kit';
import { mixSolid } from '@/theme/color';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import {
  settingsItemOffline,
  type SettingsNavGroup,
  type SettingsNavItem,
} from '@/features/settings/settings-nav';
import type { RowMeta } from '@/features/settings/useSettingsList';
import { classifyServerUrl } from '@bookkeeprr/logic';
import { useAuth } from '@/auth/AuthContext';
import { UnencryptedNote } from '@/features/system/UnencryptedNote';

// A small number of legacy testIDs are tied to specific rows in existing e2e
// suites and must be preserved verbatim even though the nav item `key` differs.
const ROW_TESTID_OVERRIDES: Record<string, string> = {
  push: 'row-push-notifications',
  notifications: 'row-integrations',
};
export const phoneRowTestID = (key: string) => ROW_TESTID_OVERRIDES[key] ?? `row-${key}`;
export const paneRowTestID = (key: string) => `set-nav-${key}`;

/**
 * The settings list, shared by the phone hub and the tablet's leading column:
 * the profile card, every group with its status badges, the member note, Sign
 * out (confirmed in a sheet) and the mono footer. `selectedKey` / `accountOpen`
 * mark the open page of a master-detail layout.
 */
export function SettingsListBody({
  identity,
  groups,
  online,
  meta,
  onOpenAccount,
  onOpenItem,
  onSignOut,
  selectedKey,
  accountOpen,
  rowTestID = phoneRowTestID,
  groupLabel = (g) => g.label,
  extraBadge,
}: {
  identity: { name: string; email: string; role: string; isAdmin: boolean };
  groups: SettingsNavGroup[];
  online: boolean;
  meta: RowMeta;
  onOpenAccount: () => void;
  onOpenItem: (item: SettingsNavItem) => void;
  onSignOut: () => void;
  selectedKey?: string | undefined;
  accountOpen?: boolean | undefined;
  rowTestID?: (key: string) => string;
  groupLabel?: (group: SettingsNavGroup) => string;
  /** A badge a layout adds for one row (the Suwayomi review count). */
  extraBadge?: (item: SettingsNavItem) => { label: string; tone: 'warn' } | undefined;
}) {
  const t = useTokens();
  const [signOutOpen, setSignOutOpen] = useState(false);
  const { name, email, role, isAdmin } = identity;
  const { state } = useAuth();
  const unencrypted =
    state.status === 'authenticated' && classifyServerUrl(state.creds.serverUrl) === 'home-http';
  return (
    <>
      <Pressable
        testID="settings-profile-card"
        accessibilityRole="button"
        accessibilityLabel={`Account, ${name}`}
        accessibilityState={{ selected: !!accountOpen }}
        onPress={onOpenAccount}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 14,
          padding: 14,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: accountOpen ? t.primary : t.border,
          backgroundColor: accountOpen
            ? mixSolid(t.primary, t.surface, 0.14)
            : pressed
              ? t.hover
              : t.surface,
        })}
      >
        <Avatar email={email} name={name} size={56} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text
              numberOfLines={1}
              style={{
                flexShrink: 1,
                fontFamily: fonts.sans.semibold,
                fontSize: 18,
                color: t.text,
              }}
            >
              {name}
            </Text>
            <Badge tone="primary" testID="settings-role-badge">
              {role.toUpperCase()}
            </Badge>
          </View>
          <Text
            numberOfLines={1}
            style={{ fontFamily: fonts.mono.regular, fontSize: 12.5, color: t.textMuted }}
          >
            {email}
          </Text>
          <Text style={[text.rowSub, { color: t.textMuted }]}>Account, sign-in and security</Text>
        </View>
        <ChevronRight size={16} color={t.textMuted} />
      </Pressable>

      {groups.map((group) => (
        <ListGroup
          key={group.label}
          title={groupLabel(group)}
          testID={`settings-group-${group.label}`}
        >
          {group.items.map((item) => {
            const gated = !online && settingsItemOffline(item) === 'server';
            const value = meta.valueOf(item);
            const badge = meta.badgeOf(item) ?? extraBadge?.(item);
            return (
              <ListRow
                key={item.key}
                testID={rowTestID(item.key)}
                icon={item.Icon}
                tint={group.tint}
                label={item.label}
                selected={item.key === selectedKey}
                {...(item.sub ? { sub: item.sub } : {})}
                {...(gated ? { disabledReason: 'Needs connection' } : {})}
                {...(value ? { value } : {})}
                {...(badge ? { badge } : {})}
                onPress={() => onOpenItem(item)}
              />
            );
          })}
        </ListGroup>
      ))}

      {!isAdmin ? (
        <Text
          testID="settings-member-note"
          style={[text.rowSub, { marginTop: 16, paddingHorizontal: 4, color: t.textMuted }]}
        >
          Server settings like indexers, users and updates are managed by an admin.
        </Text>
      ) : null}

      <Pressable
        testID="btn-signout"
        accessibilityRole="button"
        onPress={() => setSignOutOpen(true)}
        style={({ pressed }) => ({
          marginTop: 24,
          height: 52,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: pressed ? t.hover : t.surface,
        })}
      >
        <LogOut size={18} color={t.err} />
        <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 16, color: t.err }}>
          Sign out
        </Text>
      </Pressable>
      {unencrypted ? (
        <View style={{ marginTop: 16 }}>
          <UnencryptedNote testID="settings-unencrypted-note" />
        </View>
      ) : null}
      <Text
        testID="settings-footer"
        style={{
          marginTop: 12,
          textAlign: 'center',
          fontFamily: fonts.mono.regular,
          fontSize: 11,
          color: t.textMuted,
        }}
      >
        {meta.footer}
      </Text>

      <AdaptiveSheet
        testID="signout-sheet"
        open={signOutOpen}
        onClose={() => setSignOutOpen(false)}
        label="Sign out"
        title="Sign out of bookkeeprr?"
        sub="You'll need to sign in again on this device."
      >
        <View style={{ paddingHorizontal: 20, paddingBottom: 20 }}>
          <Button
            testID="btn-signout-confirm"
            label="Sign out"
            variant="danger"
            onPress={() => {
              setSignOutOpen(false);
              onSignOut();
            }}
          />
        </View>
      </AdaptiveSheet>
    </>
  );
}
