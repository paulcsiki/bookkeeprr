import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { BackButton } from '../NavButtons';
import { useKitPlatform } from '../platform';
import { useShellInsets } from '../ShellInsets';

/**
 * Header row of a pushed tablet page (the tablet designs' `header`, not the
 * phone `PushBar`): back button, the title always visible with an optional mono
 * eyebrow under it, and trailing actions.
 * iPad: round glass back chevron, 30px display title. Android: plain arrow, 22px
 * regular title, at least 64px tall, and the shell's top-trailing room
 * (`useShellInsets().trailing`) stays free for its Activity button and avatar.
 * `insetTop` pads for the status bar on Android (the iPad shell row already
 * sits above the content). testIDs: `${testID}` (default `tablet-push-header`),
 * `-title`, `-eyebrow`; the back button keeps `back-button`.
 */
export function TabletPushHeader({
  title,
  eyebrow,
  backLabel,
  onBack,
  actions,
  insetTop = true,
  testID = 'tablet-push-header',
}: {
  title: string;
  eyebrow?: string | undefined;
  backLabel: string;
  onBack: () => void;
  actions?: ReactNode | undefined;
  insetTop?: boolean | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const android = useKitPlatform() === 'android';
  const insets = useSafeAreaInsets();
  const { trailing } = useShellInsets();
  return (
    <View
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 20,
        paddingTop: android ? (insetTop ? insets.top : 0) : 16,
        paddingBottom: 8,
        paddingRight: 20 + (android ? trailing : 0),
        minHeight: android ? 64 + (insetTop ? insets.top : 0) : 0,
        zIndex: 20,
      }}
    >
      <BackButton onBack={onBack} label={`Back to ${backLabel}`} />
      <View style={{ flex: 1, minWidth: 0, paddingLeft: 8 }}>
        <Text
          testID={`${testID}-title`}
          accessibilityRole="header"
          numberOfLines={1}
          style={
            android
              ? { fontFamily: fonts.sans.regular, fontSize: 22, lineHeight: 28, color: t.text }
              : {
                  fontFamily: fonts.display.semibold,
                  fontSize: 30,
                  lineHeight: 34,
                  letterSpacing: -0.6,
                  color: t.text,
                }
          }
        >
          {title}
        </Text>
        {eyebrow ? (
          <Text
            testID={`${testID}-eyebrow`}
            numberOfLines={1}
            style={[text.eyebrow, { color: t.textMuted }]}
          >
            {eyebrow}
          </Text>
        ) : null}
      </View>
      {actions ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>{actions}</View>
      ) : null}
    </View>
  );
}
