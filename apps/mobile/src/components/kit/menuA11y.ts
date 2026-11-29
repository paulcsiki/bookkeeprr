import type { AccessibilityActionEvent } from 'react-native';
import type { MenuItem } from './Menu';

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

/**
 * Accessibility actions that mirror a press-and-hold menu, so VoiceOver,
 * TalkBack and switch users reach every item without the hold gesture. Spread
 * the result onto the Pressable that owns the `onLongPress`.
 */
export function menuAccessibilityProps(items: readonly MenuItem[] | undefined): {
  accessibilityActions?: { name: string; label: string }[];
  onAccessibilityAction?: (e: AccessibilityActionEvent) => void;
} {
  const live = (items ?? []).filter((i) => !i.disabled);
  if (live.length === 0) return {};
  const named = live.map((i) => ({ name: i.id ?? slug(i.label), item: i }));
  return {
    accessibilityActions: named.map((n) => ({ name: n.name, label: n.item.label })),
    onAccessibilityAction: (e) =>
      named.find((n) => n.name === e.nativeEvent.actionName)?.item.onPress(),
  };
}
