import { useState, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { RefreshCw, WifiOff } from 'lucide-react-native';
import { useKitPlatform } from '@/components/kit';
import { useConnectivity } from '@/state/connectivityStore';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { IconTile, OnbScreen } from './ui';
import { Actions, OnbButton as Button, useOnb } from './tabletUi';

/** "You're offline" (mock `Offline`): connecting to a server needs a network. */
export function OfflineScreen({ onBack }: { onBack?: (() => void) | undefined }) {
  const t = useTokens();
  const [checking, setChecking] = useState(false);
  const { tablet } = useOnb();
  const android = useKitPlatform() === 'android';
  const retry = async () => {
    setChecking(true);
    try {
      const s = await NetInfo.fetch();
      useConnectivity
        .getState()
        .setDeviceOnline(!!s.isConnected && s.isInternetReachable !== false);
    } finally {
      setChecking(false);
    }
  };
  return (
    <OnbScreen testID="screen-offline" onBack={onBack} center plain>
      <View style={{ alignItems: 'center', paddingVertical: 48 }}>
        <IconTile icon={WifiOff} size={64} muted tone="elevated" />
        <Text
          accessibilityRole="header"
          style={{ marginTop: 20, fontFamily: fonts.display.semibold, fontSize: 24, color: t.text }}
        >
          You&apos;re offline
        </Text>
        <Text
          style={[
            text.body,
            {
              marginTop: 8,
              maxWidth: tablet ? 380 : 300,
              textAlign: 'center',
              lineHeight: 23,
              color: t.textMuted,
            },
          ]}
        >
          {`Connecting to a server needs a network. Join Wi-Fi or turn on ${tablet && !android ? 'cellular' : 'mobile'} data, then try again.`}
        </Text>
        <View style={{ marginTop: 28, alignSelf: tablet ? 'center' : 'stretch' }}>
          <Actions>
            <Button
              testID="btn-offline-retry"
              label="Try again"
              icon={RefreshCw}
              size="lg"
              loading={checking}
              onPress={() => {
                void retry();
              }}
            />
          </Actions>
        </View>
      </View>
    </OnbScreen>
  );
}

/**
 * Renders the Offline screen instead of `children` while the device has no
 * network (the steps that talk to a server: address, sign-in, setup).
 */
export function OfflineGate({
  children,
  onBack,
}: {
  children: ReactNode;
  onBack?: (() => void) | undefined;
}) {
  const online = useConnectivity((s) => s.deviceOnline);
  if (!online) return <OfflineScreen onBack={onBack} />;
  return <>{children}</>;
}
