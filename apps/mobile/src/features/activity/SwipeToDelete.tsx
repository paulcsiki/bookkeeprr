import { useRef, type ReactNode } from 'react';
import { View, Text, Pressable } from 'react-native';
// gesture-handler v3 removed the legacy `Swipeable`; `ReanimatedSwipeable`
// (same props API) is its replacement, exported from this subpath.
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from 'react-native-gesture-handler/ReanimatedSwipeable';
import { Trash2, RefreshCw } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { text } from '@/theme/typography';

interface Props {
  children: ReactNode;
  /** Called when the revealed action is tapped (or a full swipe is confirmed). */
  onDelete: () => void;
  /** Action label, e.g. "Cancel" (in-progress) or "Remove" (history/blocked). */
  label?: string;
  testID?: string;
  /**
   * testID for the accessible row itself. iOS collapses an accessible
   * element's children out of the UI-test tree, so row-level e2e ids live here.
   */
  rowTestID?: string;
  /** Optional extra action revealed before Remove (e.g. "Re-search"). */
  secondary?: { label: string; onPress: () => void; testID: string };
  /**
   * Screen-reader label for the whole row. The row is one accessible element
   * (screen readers can't swipe), so its swipe actions are offered as
   * accessibility actions on it and inner controls are not separately focusable.
   */
  accessibilityLabel: string;
  /**
   * Optional "Show full error" action for rows whose inner details toggle is
   * hidden from screen readers by the accessible row.
   */
  details?: { label: string; onPress: () => void };
}

/**
 * Swipe-left-to-reveal a destructive action behind a list row. The row itself
 * gets an opaque background so the action doesn't bleed through during the
 * swipe. Tapping the revealed action runs `onDelete` and closes the row.
 */
export function SwipeToDelete({
  children,
  onDelete,
  label = 'Remove',
  testID,
  rowTestID,
  secondary,
  accessibilityLabel,
  details,
}: Props) {
  const t = useTokens();
  const ref = useRef<SwipeableMethods>(null);

  return (
    <ReanimatedSwipeable
      ref={ref}
      friction={2}
      rightThreshold={40}
      overshootRight={false}
      renderRightActions={() => (
        <View style={{ flexDirection: 'row' }}>
          {secondary ? (
            <Pressable
              testID={secondary.testID}
              accessibilityRole="button"
              accessibilityLabel={secondary.label}
              onPress={() => {
                ref.current?.close();
                secondary.onPress();
              }}
              style={{
                width: 96,
                backgroundColor: t.primary,
                alignItems: 'center',
                justifyContent: 'center',
                gap: 4,
              }}
            >
              <RefreshCw size={18} color={t.primaryFg} strokeWidth={2} />
              <Text style={[text.monoSm, { color: t.primaryFg }]}>
                {secondary.label.toUpperCase()}
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            testID={testID}
            accessibilityRole="button"
            accessibilityLabel={label}
            onPress={() => {
              ref.current?.close();
              onDelete();
            }}
            style={{
              width: 96,
              backgroundColor: t.err,
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
            }}
          >
            <Trash2 size={18} color={t.errOn} strokeWidth={2} />
            <Text style={[text.monoSm, { color: t.errOn }]}>{label.toUpperCase()}</Text>
          </Pressable>
        </View>
      )}
    >
      {/* Screen readers can't swipe: expose the revealed actions as
          accessibility actions on the row instead. */}
      <View
        testID={rowTestID}
        style={{ backgroundColor: t.bg }}
        accessible
        accessibilityLabel={accessibilityLabel}
        accessibilityActions={[
          ...(details ? [{ name: 'details', label: details.label }] : []),
          ...(secondary ? [{ name: 'secondary', label: secondary.label }] : []),
          { name: 'delete', label },
        ]}
        onAccessibilityAction={(e) => {
          switch (e.nativeEvent.actionName) {
            case 'delete':
              onDelete();
              break;
            case 'secondary':
              secondary?.onPress();
              break;
            case 'details':
              details?.onPress();
              break;
          }
        }}
      >
        {children}
      </View>
    </ReanimatedSwipeable>
  );
}
