import { Pressable, Text } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { mixSolid } from '@/theme/color';
import { fonts } from '@/theme/typography';

/**
 * Material 3 extended FAB for the screen's primary create action on Android
 * (e.g. Library "Add series", Settings "Add folder"): 56px, 16dp corners, tonal
 * primary-container fill (30% primary into the card) with foreground ink.
 * Position it yourself (absolute, bottom-right above the nav bar). iOS puts the
 * same action in the header instead, so screens render this only on Android.
 * `collapsed` hides the label (shrinks to a 56px square while scrolling).
 * testID default `fab`.
 */
export function Fab({
  icon: Icon,
  label,
  onPress,
  collapsed,
  testID = 'fab',
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  collapsed?: boolean | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        height: 56,
        minWidth: 56,
        paddingHorizontal: collapsed ? 0 : 16,
        borderRadius: 16,
        backgroundColor: mixSolid(t.primary, t.surface, pressed ? 0.4 : 0.3),
        elevation: 3,
      })}
    >
      <Icon size={24} color={t.text} />
      {collapsed ? null : (
        <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: t.text }}>{label}</Text>
      )}
    </Pressable>
  );
}
