import { Pressable, Text, View } from 'react-native';
import {
  CircleUserRound,
  CloudOff,
  Globe,
  LogOut,
  Palette,
  Smartphone,
  UserRound,
} from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import type { AccountDestination } from '@/features/dashboard/AccountSheet';
import { Avatar } from '../../Avatar';
import { ActionList } from '../Menu';
import { Badge } from '../Badge';
import { useKitPlatform } from '../platform';
import { TabletPopover } from './TabletPopover';
import { useDeviceName } from './useDeviceName';

/**
 * Account menu behind the shell's avatar (tkit `AccountMenu`): iPad popover /
 * M3 account card anchored under the top-trailing corner. Same content as the
 * phone Account sheet: your name and email (only ever shown to you), role, the
 * server and its connection state, shortcuts (profile and stats, account,
 * appearance, sign in another device, downloads on this iPad / tablet) and Sign
 * out. testIDs: `account-menu` (popover), `account-<destination>`,
 * `account-sign-out`, `account-email`, `account-role`.
 */
export function AccountMenu({
  open,
  onClose,
  name,
  email,
  avatarLocalPath,
  role,
  serverHost,
  online,
  onNavigate,
  onSignOut,
}: {
  open: boolean;
  onClose: () => void;
  name: string;
  email: string | null;
  avatarLocalPath?: string | null | undefined;
  role: 'admin' | 'user' | null;
  serverHost: string;
  online: boolean;
  onNavigate: (to: AccountDestination) => void;
  onSignOut: () => void;
}) {
  const t = useTokens();
  const android = useKitPlatform() === 'android';
  const device = useDeviceName();
  const go = (to: AccountDestination) => () => {
    onClose();
    onNavigate(to);
  };
  const signOut = () => {
    onClose();
    onSignOut();
  };
  return (
    <TabletPopover
      open={open}
      onClose={onClose}
      label="Account"
      top={android ? 80 : 64}
      testID="account-menu"
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 12 }}>
        <Avatar
          size={48}
          name={name}
          email={email ?? ''}
          avatarLocalPath={avatarLocalPath ?? null}
        />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            numberOfLines={1}
            style={{ fontFamily: fonts.sans.semibold, fontSize: 17, color: t.text }}
          >
            {name}
          </Text>
          {email ? (
            <Text
              testID="account-email"
              numberOfLines={1}
              style={{ fontFamily: fonts.mono.regular, fontSize: 12.5, color: t.textMuted }}
            >
              {email}
            </Text>
          ) : null}
        </View>
        {role ? (
          <Badge tone={role === 'admin' ? 'primary' : 'neutral'} testID="account-role">
            {role === 'admin' ? 'Admin' : 'Member'}
          </Badge>
        ) : null}
      </View>
      <View
        style={{
          marginBottom: 12,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          borderRadius: 12,
          backgroundColor: t.elevated,
          paddingHorizontal: 12,
          paddingVertical: 10,
        }}
      >
        <Globe size={14} color={t.textMuted} />
        <Text
          numberOfLines={1}
          style={{ flex: 1, fontFamily: fonts.mono.regular, fontSize: 12, color: t.textMuted }}
        >
          {serverHost}
        </Text>
        <View
          style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: online ? t.ok : t.warn }}
        />
        <Text style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: t.textMuted }}>
          {online ? 'Connected' : 'Offline'}
        </Text>
      </View>
      <ActionList
        testID="account"
        items={[
          {
            id: 'profile',
            icon: CircleUserRound,
            label: 'Profile and stats',
            onPress: go('profile'),
          },
          { id: 'account', icon: UserRound, label: 'Account', onPress: go('account') },
          { id: 'appearance', icon: Palette, label: 'Appearance', onPress: go('appearance') },
          { id: 'pair', icon: Smartphone, label: 'Sign in another device', onPress: go('pair') },
          {
            id: 'downloads',
            icon: CloudOff,
            label: `Downloads on ${device}`,
            onPress: go('downloads'),
          },
        ]}
      />
      <View style={{ marginTop: 12 }}>
        {android ? (
          <Pressable
            testID="account-sign-out"
            accessibilityRole="button"
            onPress={signOut}
            style={({ pressed }) => ({
              minHeight: 48,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              paddingHorizontal: 14,
              borderRadius: 24,
              borderWidth: 1,
              borderColor: t.textMuted,
              backgroundColor: pressed ? t.hover : undefined,
            })}
          >
            <LogOut size={18} color={t.err} />
            <Text style={{ fontFamily: fonts.sans.medium, fontSize: 15, color: t.err }}>
              Sign out
            </Text>
          </Pressable>
        ) : (
          <ActionList
            testID="account"
            items={[
              { id: 'sign-out', icon: LogOut, label: 'Sign out', danger: true, onPress: signOut },
            ]}
          />
        )}
      </View>
    </TabletPopover>
  );
}
