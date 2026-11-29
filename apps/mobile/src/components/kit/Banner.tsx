import type { ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { AlertTriangle, CloudOff, Info, type LucideIcon } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { badgeColors } from './Badge';
import { useDeviceNoun } from './tablet/useDeviceName';

export type BannerTone = 'warn' | 'err' | 'info' | 'ok';

/**
 * Solid status banner (mock home offline notice, onboarding `ErrorBox`):
 * radius 16, the tone as the fill with its paired ink, a leading icon, an
 * optional bold `title` lead-in, body text and an underlined text action.
 * `err` is announced as an alert. testIDs: `${testID}`, `${testID}-action`.
 */
export function Banner({
  tone = 'warn',
  icon,
  title,
  children,
  action,
  testID = 'banner',
}: {
  tone?: BannerTone | undefined;
  icon?: LucideIcon | undefined;
  title?: string | undefined;
  children?: ReactNode | undefined;
  action?: { label: string; onPress: () => void } | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const c = badgeColors(t, tone);
  const Icon = icon ?? (tone === 'info' ? Info : AlertTriangle);
  return (
    <View
      testID={testID}
      accessibilityRole={tone === 'err' ? 'alert' : undefined}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        borderRadius: 16,
        paddingHorizontal: 14,
        paddingVertical: 12,
        backgroundColor: c.bg,
      }}
    >
      <Icon size={18} color={c.fg} />
      <Text
        style={{
          flex: 1,
          fontFamily: fonts.sans.regular,
          fontSize: 13.5,
          lineHeight: 18,
          color: c.fg,
        }}
      >
        {title ? <Text style={{ fontFamily: fonts.sans.semibold }}>{`${title} `}</Text> : null}
        {children}
      </Text>
      {action ? (
        <Pressable
          testID={`${testID}-action`}
          accessibilityRole="button"
          onPress={action.onPress}
          style={{ minHeight: 36, justifyContent: 'center' }}
        >
          <Text
            style={{
              fontFamily: fonts.sans.semibold,
              fontSize: 13.5,
              color: c.fg,
              textDecorationLine: 'underline',
            }}
          >
            {action.label}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/**
 * The redesign's standard offline notice: "You're offline. Showing what's
 * saved on this phone." (this iPad / this tablet on tablets) with an optional
 * Downloads action.
 */
export function OfflineBanner({
  onDownloads,
  message,
  testID = 'offline-banner',
}: {
  onDownloads?: (() => void) | undefined;
  message?: string | undefined;
  testID?: string | undefined;
}) {
  const device = useDeviceNoun();
  return (
    <Banner
      tone="warn"
      icon={CloudOff}
      title="You're offline."
      action={onDownloads ? { label: 'Downloads', onPress: onDownloads } : undefined}
      testID={testID}
    >
      {message ?? `Showing what's saved on ${device}.`}
    </Banner>
  );
}
