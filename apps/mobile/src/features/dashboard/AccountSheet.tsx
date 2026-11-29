import { Text, View } from 'react-native';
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
import { ActionList, Avatar, Badge, Sheet, useDeviceNoun } from '@/components/kit';
import { Swatch } from './widgets/parts';

export type AccountDestination = 'profile' | 'account' | 'appearance' | 'pair' | 'downloads';

/**
 * Account sheet behind the Home avatar (mock `AccountSheet`): your own name
 * and email (only ever shown to you), role, the server and its connection
 * state, shortcuts into your profile and settings, and Sign out.
 * testIDs: `home-account-sheet`, `account-<destination>`, `account-sign-out`.
 */
export function AccountSheet({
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
  const device = useDeviceNoun();
  const go = (to: AccountDestination) => () => {
    onClose();
    onNavigate(to);
  };
  return (
    <Sheet open={open} onClose={onClose} label="Account" testID="home-account-sheet">
      <View style={{ paddingHorizontal: 20, paddingTop: 4, paddingBottom: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 16 }}>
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
            <View style={{ justifyContent: 'center' }}>
              <Badge tone={role === 'admin' ? 'primary' : 'neutral'} testID="account-role">
                {role === 'admin' ? 'Admin' : 'Member'}
              </Badge>
            </View>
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
          <Swatch color={online ? t.ok : t.warn} size={8} round />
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
          <ActionList
            testID="account"
            items={[
              {
                id: 'sign-out',
                icon: LogOut,
                label: 'Sign out',
                danger: true,
                onPress: () => {
                  onClose();
                  onSignOut();
                },
              },
            ]}
          />
        </View>
      </View>
    </Sheet>
  );
}
