import { useCallback, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  Pressable,
  Text,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
} from 'react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { useWindowSideInsets } from '@/components/SideInsets';
import { fonts } from '@/theme/typography';
import { TRANSPARENT } from '@/theme/color';
import { useKitPlatform } from '../platform';
import { Glass } from '../Glass';
import { MODAL_ORIENTATIONS } from '../modalOrientations';
import type { MenuItem } from '../Menu';
import { useOverlayTransition } from './useOverlayTransition';

/** Long-press duration that opens a context menu (the designs: 450 ms). */
export const CTX_LONG_PRESS_MS = 450;
const MENU_WIDTH = 260;
const EDGE = 12;

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

/** Clamps a press point so a menu of `rows` rows stays inside the window. */
export function placeMenu(
  at: { x: number; y: number },
  rows: number,
  hasTitle: boolean,
  win: { width: number; height: number },
  rowH = 46,
): { left: number; top: number } {
  const height = rows * rowH + (hasTitle ? 40 : 0) + 24;
  return {
    left: Math.max(EDGE, Math.min(at.x, win.width - MENU_WIDTH - EDGE)),
    top: Math.max(EDGE, Math.min(at.y, win.height - height)),
  };
}

/**
 * State for a context menu opened at the press point. Spread `pressProps` on a
 * `Pressable` (it adds the 450 ms long-press), render `<ContextMenu at={at}
 * onClose={close} .../>`. Right-click is not wired: React Native exposes no
 * secondary-click event on Pressable, so long-press is the only trigger.
 */
export function useContextMenu() {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const close = useCallback(() => setAt(null), []);
  const openAt = useCallback((e: GestureResponderEvent) => {
    setAt({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY });
  }, []);
  const pressProps = {
    onLongPress: openAt,
    delayLongPress: CTX_LONG_PRESS_MS,
  };
  return { at, close, openAt, pressProps };
}

/**
 * Context menu at the press point (tkit `CtxMenu`).
 * iPad: glass menu (14 radius), 44px rows with the icon trailing, a thick
 *   separator between groups, a dimmed backdrop.
 * Android: M3 menu (4dp radius, `elevated2`), 48px rows with a leading icon, a
 *   hairline between groups.
 * `danger` items are red. Tapping an item closes the menu, then runs it.
 * testIDs: `ctx-menu`, `ctx-menu-backdrop`, `ctx-${id}` per item.
 */
export function ContextMenu({
  at,
  onClose,
  title,
  groups,
}: {
  at: { x: number; y: number } | null;
  onClose: () => void;
  title?: string | undefined;
  groups: readonly (readonly MenuItem[])[];
}) {
  const t = useTokens();
  const android = useKitPlatform() === 'android';
  const win0 = useWindowDimensions();
  const side = useWindowSideInsets();
  // Inside the window's side insets (a native Modal ignores the root padding):
  // place in the reduced frame (the press point shifted into it), then offset back.
  const win = { width: win0.width - side.left - side.right, height: win0.height };
  const { mounted, progress } = useOverlayTransition(!!at, 160, 140);
  // Keep the last position while the exit animation plays.
  const last = useRef(at);
  if (at) last.current = at;
  if (!mounted || !last.current) return null;

  const rows = groups.reduce((n, g) => n + g.length, 0);
  const framed = placeMenu(
    { x: last.current.x - side.left, y: last.current.y },
    rows,
    !!title,
    win,
    android ? 48 : 46,
  );
  const pos = { left: framed.left + side.left, top: framed.top };
  const ink = (it: MenuItem) => (it.danger ? t.err : t.text);
  const row = (it: MenuItem) => {
    const Icon = it.icon;
    const icon = <Icon size={android ? 20 : 18} color={it.danger ? t.err : t.textMuted} />;
    return (
      <Pressable
        key={it.label}
        testID={`ctx-${it.id ?? slug(it.label)}`}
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
          height: android ? 48 : 44,
          paddingHorizontal: 16,
          backgroundColor: pressed ? t.hover : TRANSPARENT,
        })}
      >
        {android ? icon : null}
        <Text
          numberOfLines={1}
          style={{ flex: 1, fontFamily: fonts.sans.regular, fontSize: 15, color: ink(it) }}
        >
          {it.label}
        </Text>
        {it.hint ? (
          <Text style={{ fontFamily: fonts.sans.regular, fontSize: 12.5, color: t.textMuted }}>
            {it.hint}
          </Text>
        ) : null}
        {android ? null : icon}
      </Pressable>
    );
  };
  const body = (
    <>
      {title ? (
        <Text
          numberOfLines={1}
          style={{
            paddingHorizontal: 16,
            paddingVertical: 6,
            fontFamily: fonts.sans.medium,
            fontSize: 12.5,
            color: t.textMuted,
          }}
        >
          {title}
        </Text>
      ) : null}
      {groups.map((g, gi) => (
        <View
          key={gi}
          style={
            gi === 0
              ? null
              : android
                ? { marginTop: 4, paddingTop: 4, borderTopWidth: 1, borderTopColor: t.border }
                : { borderTopWidth: 6, borderTopColor: t.glassOn }
          }
        >
          {g.map(row)}
        </View>
      ))}
    </>
  );
  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      supportedOrientations={MODAL_ORIENTATIONS}
      onRequestClose={onClose}
    >
      <View style={{ flex: 1 }} accessibilityViewIsModal={!!at}>
        <Animated.View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            opacity: progress,
            backgroundColor: android ? undefined : t.scrim,
          }}
        >
          <Pressable
            testID="ctx-menu-backdrop"
            accessibilityRole="button"
            accessibilityLabel="Close menu"
            onPress={onClose}
            style={{ flex: 1 }}
          />
        </Animated.View>
        <Animated.View
          testID="ctx-menu"
          accessibilityRole="menu"
          accessibilityLabel={title ?? 'Actions'}
          style={{
            position: 'absolute',
            left: pos.left,
            top: pos.top,
            width: MENU_WIDTH,
            opacity: progress,
            transform: [
              { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-4, 0] }) },
              { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.98, 1] }) },
            ],
          }}
        >
          {android ? (
            <View
              style={{
                paddingVertical: 8,
                borderRadius: 4,
                backgroundColor: t.elevated2,
                elevation: 8,
              }}
            >
              {body}
            </View>
          ) : (
            <Glass radius={14} tint={t.glassSheet} style={{ paddingVertical: 4 }}>
              {body}
            </Glass>
          )}
        </Animated.View>
      </View>
    </Modal>
  );
}
