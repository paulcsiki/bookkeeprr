import { Pressable } from 'react-native';
import { Glass } from './Glass';
import { ArrowLeft, ChevronLeft, type LucideIcon } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { TRANSPARENT } from '@/theme/color';
import { useKitPlatform } from './platform';

/**
 * Back button per platform (mock `BackButton`).
 * iOS 26: chevron in a 44px round glass button, no label.
 * Android: Material arrow_back as a 48px plain icon button; `overMedia` puts it
 * in an `elevated` circle for contrast over a cover hero.
 * `label` is the accessible name, e.g. "Back to Library".
 */
export function BackButton({
  onBack,
  label = 'Back',
  overMedia,
  testID = 'back-button',
}: {
  onBack: () => void;
  label?: string | undefined;
  overMedia?: boolean | undefined;
  testID?: string | undefined;
}) {
  return (
    <BarIconButton
      icon={useKitPlatform() === 'android' ? ArrowLeft : ChevronLeft}
      label={label}
      onPress={onBack}
      overMedia={overMedia}
      testID={testID}
      iconSize={24}
    />
  );
}

/**
 * Trailing bar action (mock `BarIconButton`): 44px glass circle on iOS, 48px
 * plain icon button on Android (filled `elevated` circle when `overMedia`).
 */
export function BarIconButton({
  icon: Icon,
  label,
  onPress,
  overMedia,
  testID,
  iconSize,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  overMedia?: boolean | undefined;
  testID?: string | undefined;
  iconSize?: number | undefined;
}) {
  const t = useTokens();
  const android = useKitPlatform() === 'android';
  const icon = (
    <Icon size={iconSize ?? (android ? 24 : 21)} color={t.text} strokeWidth={android ? 2 : 2.2} />
  );
  if (android) {
    return (
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        style={({ pressed }) => ({
          width: 48,
          height: 48,
          borderRadius: 24,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: pressed ? t.hover : overMedia ? t.elevated : TRANSPARENT,
        })}
      >
        {icon}
      </Pressable>
    );
  }
  // iOS 26: a 44px glass circle (real blur) that shrinks slightly when pressed.
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={2}
      style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.95 : 1 }] })}
    >
      <Glass
        testID={testID ? `${testID}-glass` : undefined}
        radius={22}
        shadow={false}
        style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
      >
        {icon}
      </Glass>
    </Pressable>
  );
}
