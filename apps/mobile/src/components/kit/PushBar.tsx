import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTokens } from '@/theme/ThemeProvider';
import { TRANSPARENT } from '@/theme/color';
import { text } from '@/theme/typography';
import { BackButton } from './NavButtons';
import { useKitPlatform } from './platform';
import { Glass } from './Glass';
import { useShellInsets } from './ShellInsets';

/**
 * Navigation bar for pushed screens (mock `PushBar`). Sits above the scroll
 * view, never floats over content.
 * iOS: round glass back button left, title fades in once the large title has
 *   scrolled away (`scrolled`), actions right; glass + hairline when scrolled.
 * Android: M3 small top app bar - back arrow, left-aligned 22px title always
 *   visible, action icons right; `elevated` surface when content is under it.
 * `insetTop` (default true) pads for the status bar.
 */
export function PushBar({
  backLabel,
  onBack,
  title,
  scrolled,
  actions,
  insetTop = true,
  testID = 'push-bar',
}: {
  backLabel: string;
  onBack: () => void;
  title: string;
  scrolled: boolean;
  actions?: ReactNode | undefined;
  insetTop?: boolean | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const android = useKitPlatform() === 'android';
  const top = insetTop ? insets.top : 0;
  const { trailing } = useShellInsets();

  if (android) {
    return (
      <View
        testID={testID}
        style={{ paddingTop: top, backgroundColor: scrolled ? t.elevated : t.bg, zIndex: 20 }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            height: 64,
            paddingLeft: 4,
            paddingRight: 4 + trailing,
          }}
        >
          <BackButton onBack={onBack} label={`Back to ${backLabel}`} />
          <Text
            testID={`${testID}-title`}
            numberOfLines={1}
            accessibilityRole="header"
            style={[text.barTitleAndroid, { flex: 1, paddingLeft: 4, color: t.text }]}
          >
            {title}
          </Text>
          {actions}
        </View>
      </View>
    );
  }

  // iOS: solid background at rest; once content scrolls under it the bar turns
  // to glass (background 85% over a real blur) with a hairline.
  return (
    <Glass
      testID={testID}
      tint={scrolled ? t.glassBar : t.bg}
      bordered={false}
      shadow={false}
      style={{
        paddingTop: top,
        borderBottomWidth: 1,
        borderBottomColor: scrolled ? t.border : TRANSPARENT,
        zIndex: 20,
      }}
    >
      <View
        style={{ flexDirection: 'row', alignItems: 'center', height: 52, paddingHorizontal: 16 }}
      >
        <View style={{ flex: 1, alignItems: 'flex-start' }}>
          <BackButton onBack={onBack} label={`Back to ${backLabel}`} />
        </View>
        <Text
          testID={`${testID}-title`}
          numberOfLines={1}
          accessibilityElementsHidden={!scrolled}
          importantForAccessibility={scrolled ? 'auto' : 'no-hide-descendants'}
          style={[text.barTitle, { maxWidth: 180, color: t.text, opacity: scrolled ? 1 : 0 }]}
        >
          {title}
        </Text>
        <View style={{ flex: 1, flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
          {actions}
        </View>
      </View>
    </Glass>
  );
}
