import type { ReactNode } from 'react';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { text } from '@/theme/typography';
import { BarIconButton } from './NavButtons';
import { useShellInsets } from './ShellInsets';

/**
 * Contextual selection bar (Android multi-select, entered by long-pressing a
 * `SwipeRow`): replaces the top app bar while items are selected - X to leave
 * selection, "N selected", then action icons (`BarIconButton`s). Solid
 * `elevated2` fill. Pair removals with an Undo toast.
 * testIDs: `selection-bar`, `selection-bar-close`, `selection-bar-count`.
 */
export function SelectionBar({
  count,
  label,
  onClose,
  actions,
  insetTop = true,
}: {
  count: number;
  /** Replaces "N selected" (e.g. "2 titles · 5 items"). */
  label?: string | undefined;
  onClose: () => void;
  actions?: ReactNode | undefined;
  insetTop?: boolean | undefined;
}) {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  // Tablet shell: its Activity button and avatar float over the trailing corner.
  const { trailing } = useShellInsets();
  return (
    <View
      testID="selection-bar"
      style={{ paddingTop: insetTop ? insets.top : 0, backgroundColor: t.elevated2, zIndex: 20 }}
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
        <BarIconButton
          icon={X}
          label="Clear selection"
          onPress={onClose}
          testID="selection-bar-close"
        />
        <Text
          testID="selection-bar-count"
          accessibilityLiveRegion="polite"
          numberOfLines={1}
          style={[text.barTitleAndroid, { flex: 1, paddingLeft: 4, color: t.text }]}
        >
          {label ?? `${count} selected`}
        </Text>
        {actions}
      </View>
    </View>
  );
}
