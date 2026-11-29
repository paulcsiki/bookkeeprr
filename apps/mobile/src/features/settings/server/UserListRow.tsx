import { Pressable, Text, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { Avatar, Badge } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { TRANSPARENT } from '@/theme/color';
import { fonts, text } from '@/theme/typography';
import { useAuth } from '@/auth/AuthContext';
import { resolveAssetUri } from '@/api/asset';
import type { UserRow } from '@/api/schemas';
import { SOURCE_LABEL, agoLabel } from './format';

/**
 * One account in the Users list (design `UsersPage` row): avatar, name with a
 * "You" badge, mono email, a solid role badge (Admin / Member), Disabled or
 * Must change password, and "sign-in method - last active". The whole row opens
 * the user's actions. testIDs: `user-row-${id}` (row), `user-actions-${id}`
 * (the press target), `user-avatar-${id}`.
 */
export function UserListRow({
  user: u,
  isSelf,
  last,
  onPress,
}: {
  user: UserRow;
  isSelf: boolean;
  last?: boolean | undefined;
  onPress: () => void;
}) {
  const t = useTokens();
  const { state } = useAuth();
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';
  // The avatar resolves a custom upload first, then Gravatar (keyed off the
  // email), then initials.
  const name = u.displayName?.trim() || u.username;
  const email = u.email ?? u.username;
  return (
    <View
      testID={`user-row-${u.id}`}
      style={{
        borderBottomWidth: last ? 0 : 1,
        borderBottomColor: t.border,
        opacity: u.disabled ? 0.6 : 1,
      }}
    >
      <Pressable
        testID={`user-actions-${u.id}`}
        accessibilityRole="button"
        accessibilityLabel={`Actions for ${name}`}
        onPress={onPress}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          minHeight: 72,
          paddingHorizontal: 14,
          paddingVertical: 10,
          backgroundColor: pressed ? t.hover : TRANSPARENT,
        })}
      >
        <Avatar
          testID={`user-avatar-${u.id}`}
          size={40}
          name={name}
          email={email}
          avatarUrl={resolveAssetUri(serverUrl, u.avatarUrl)}
        />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text
              numberOfLines={1}
              style={{ flexShrink: 1, fontFamily: fonts.sans.medium, fontSize: 15, color: t.text }}
            >
              {name}
            </Text>
            {isSelf ? <Badge testID={`user-you-${u.id}`}>You</Badge> : null}
          </View>
          <Text numberOfLines={1} style={[text.monoSm, { fontSize: 11.5, color: t.textMuted }]}>
            {email}
          </Text>
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 4,
              marginTop: 2,
            }}
          >
            <Badge testID={`user-role-${u.id}`} tone={u.role === 'admin' ? 'primary' : 'neutral'}>
              {u.role === 'admin' ? 'Admin' : 'Member'}
            </Badge>
            {u.disabled ? (
              <Badge testID={`user-disabled-${u.id}`}>Disabled</Badge>
            ) : u.mustChangePassword ? (
              <Badge testID={`user-must-change-${u.id}`} tone="warn">
                Must change password
              </Badge>
            ) : null}
            <Text style={[text.monoSm, { marginLeft: 4, color: t.textMuted }]}>
              {SOURCE_LABEL[u.source]} · {agoLabel(u.lastLoginAt)}
            </Text>
          </View>
        </View>
        <ChevronRight size={16} color={t.textMuted} />
      </Pressable>
    </View>
  );
}
