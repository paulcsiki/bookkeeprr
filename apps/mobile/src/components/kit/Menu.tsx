import { Modal, Pressable, Text, View } from 'react-native';
import type { LucideIcon } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { useWindowSideInsets } from '@/components/SideInsets';
import { TRANSPARENT } from '@/theme/color';
import { fonts } from '@/theme/typography';
import { MODAL_ORIENTATIONS } from './modalOrientations';

export interface MenuItem {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  danger?: boolean | undefined;
  /** Muted trailing text (a count, a current value). */
  hint?: string | undefined;
  /** Stable testID suffix; defaults to a slug of the label. */
  id?: string | undefined;
  /** Shown dimmed and not pressable (e.g. a server action while offline). */
  disabled?: boolean | undefined;
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

/**
 * Stacked action list inside a sheet (mock `ActionList`): `elevated` rounded
 * block, 52px rows with an 18px icon, red text for `danger`. This is the iOS
 * "more" menu; Android uses `DropMenu` for the same items.
 * testIDs: `${testID}-${id}` per row.
 */
export function ActionList({
  items,
  testID = 'action',
}: {
  items: readonly MenuItem[];
  testID?: string;
}) {
  const t = useTokens();
  return (
    <View
      style={{
        borderRadius: 16,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.elevated,
        overflow: 'hidden',
      }}
    >
      {items.map((it, i) => (
        <Pressable
          key={it.label}
          testID={`${testID}-${it.id ?? slug(it.label)}`}
          accessibilityRole="button"
          accessibilityState={{ disabled: !!it.disabled }}
          disabled={it.disabled}
          onPress={it.onPress}
          style={({ pressed }) => ({
            opacity: it.disabled ? 0.5 : 1,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            minHeight: 52,
            paddingHorizontal: 14,
            borderTopWidth: i === 0 ? 0 : 1,
            borderTopColor: t.border,
            backgroundColor: pressed ? t.hover : TRANSPARENT,
          })}
        >
          <it.icon size={18} color={it.danger ? t.err : t.textMuted} />
          <Text
            style={{
              flex: 1,
              fontFamily: fonts.sans.regular,
              fontSize: 15,
              color: it.danger ? t.err : t.text,
            }}
          >
            {it.label}
          </Text>
          {it.hint ? (
            <Text style={{ fontFamily: fonts.sans.regular, fontSize: 13, color: t.textMuted }}>
              {it.hint}
            </Text>
          ) : null}
        </Pressable>
      ))}
    </View>
  );
}

/**
 * Material 3 overflow menu anchored under a top-right button (mock `DropMenu`,
 * Android). Groups are separated by a divider; tapping outside or an item
 * closes it. `top` is the distance from the window top (default 100).
 * testIDs: `drop-menu`, `drop-menu-backdrop`, `menu-${id}` per item.
 */
export function DropMenu({
  open,
  onClose,
  groups,
  top = 100,
}: {
  open: boolean;
  onClose: () => void;
  groups: readonly (readonly MenuItem[])[];
  top?: number | undefined;
}) {
  const t = useTokens();
  const side = useWindowSideInsets();
  if (!open) return null;
  return (
    <Modal
      visible
      transparent
      animationType="fade"
      supportedOrientations={MODAL_ORIENTATIONS}
      onRequestClose={onClose}
    >
      <Pressable
        testID="drop-menu-backdrop"
        accessibilityLabel="Close menu"
        onPress={onClose}
        style={{ flex: 1 }}
      >
        <View
          testID="drop-menu"
          accessibilityRole="menu"
          style={{
            position: 'absolute',
            right: 12 + side.right,
            top,
            minWidth: 220,
            maxWidth: 280,
            paddingVertical: 8,
            borderRadius: 12,
            backgroundColor: t.elevated2,
            elevation: 8,
          }}
        >
          {groups.map((g, gi) => (
            <View
              key={gi}
              style={
                gi
                  ? { marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: t.border }
                  : null
              }
            >
              {g.map((it) => (
                <Pressable
                  key={it.label}
                  testID={`menu-${it.id ?? slug(it.label)}`}
                  accessibilityRole="menuitem"
                  accessibilityState={{ disabled: !!it.disabled }}
                  disabled={it.disabled}
                  onPress={() => {
                    onClose();
                    it.onPress();
                  }}
                  style={({ pressed }) => ({
                    opacity: it.disabled ? 0.5 : 1,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    height: 48,
                    paddingHorizontal: 16,
                    backgroundColor: pressed ? t.hover : TRANSPARENT,
                  })}
                >
                  <it.icon size={20} color={it.danger ? t.err : t.textMuted} />
                  <Text
                    style={{
                      flex: 1,
                      fontFamily: fonts.sans.regular,
                      fontSize: 15,
                      color: it.danger ? t.err : t.text,
                    }}
                  >
                    {it.label}
                  </Text>
                  {it.hint ? (
                    <Text
                      style={{ fontFamily: fonts.sans.regular, fontSize: 12.5, color: t.textMuted }}
                    >
                      {it.hint}
                    </Text>
                  ) : null}
                </Pressable>
              ))}
            </View>
          ))}
        </View>
      </Pressable>
    </Modal>
  );
}
