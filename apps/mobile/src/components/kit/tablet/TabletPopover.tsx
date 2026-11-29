import { useCallback, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Animated, Modal, Pressable, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTokens } from '@/theme/ThemeProvider';
import { useWindowSideInsets } from '@/components/SideInsets';
import { useKitPlatform } from '../platform';
import { Glass } from '../Glass';
import { MODAL_ORIENTATIONS } from '../modalOrientations';
import { useOverlayTransition } from './useOverlayTransition';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const EDGE = 12;
const GAP = 8;
export const POPOVER_WIDTH = 360;

/**
 * Where an anchored popover goes: beside the anchor on its trailing side when
 * it fits, else on the leading side, else centred under / over it; vertically
 * aligned to the anchor's top and clamped inside the window.
 */
export function placePopover(
  anchor: Rect,
  size: { width: number; height: number },
  win: { width: number; height: number },
): { left: number; top: number } {
  let left = anchor.x + anchor.width + GAP;
  if (left + size.width > win.width - EDGE) {
    left = anchor.x - GAP - size.width;
    if (left < EDGE) {
      left = Math.min(
        Math.max(EDGE, anchor.x + anchor.width / 2 - size.width / 2),
        win.width - EDGE - size.width,
      );
    }
  }
  const top = Math.min(Math.max(EDGE, anchor.y), Math.max(EDGE, win.height - EDGE - size.height));
  return { left, top };
}

function shiftLeft(p: { left: number; top: number }, by: number) {
  return { left: p.left + by, top: p.top };
}

/**
 * Popover (tkit `TPopover`): iPad glass popover (24 radius) / M3 floating card
 * (28 radius, `elevated2`, dimmed backdrop). Light dismiss on the backdrop.
 * Without `anchor` it hangs under the top-trailing corner (the account menu);
 * with one (a measured window rect, see `usePopoverAnchor`) it sits beside it
 * (Calendar release details). testIDs: `${testID}` (default `tablet-popover`),
 * `-panel`, `-backdrop`.
 */
export function TabletPopover({
  open,
  onClose,
  label,
  children,
  anchor,
  top = 76,
  width = POPOVER_WIDTH,
  testID = 'tablet-popover',
}: {
  open: boolean;
  onClose: () => void;
  label: string;
  children: ReactNode;
  anchor?: Rect | null | undefined;
  /** Distance from the window top when there is no anchor. */
  top?: number | undefined;
  width?: number | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const android = useKitPlatform() === 'android';
  const win = useWindowDimensions();
  // A native Modal covers the whole window and does not inherit the root's side padding
  // (the iPhone Duo's sensor strip is a 84 pt side inset), so keep clear of it.
  const side = useWindowSideInsets();
  const { mounted, progress } = useOverlayTransition(open, 180, 140);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  if (!mounted) return null;

  const pos = anchor
    ? size
      ? shiftLeft(
          // The anchor is in window coordinates: shift it into the reduced
          // frame before placing, then shift the result back.
          placePopover({ ...anchor, x: anchor.x - side.left }, size, {
            width: win.width - side.left - side.right,
            height: win.height,
          }),
          side.left,
        )
      : { left: anchor.x + anchor.width + GAP, top: Math.max(EDGE, anchor.y) }
    : { right: 20 + side.right, top: top + insets.top };
  const panelStyle = {
    position: 'absolute' as const,
    width,
    maxWidth: win.width - side.left - side.right - 2 * EDGE,
    maxHeight: win.height - 2 * EDGE,
    opacity: anchor && !size ? 0 : progress,
    transform: [
      { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [-4, 0] }) },
      { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.98, 1] }) },
    ],
    ...pos,
  };
  return (
    <Modal
      visible
      transparent
      animationType="none"
      statusBarTranslucent
      supportedOrientations={MODAL_ORIENTATIONS}
      onRequestClose={onClose}
    >
      <View
        testID={testID}
        accessibilityViewIsModal={open}
        accessibilityLabel={label}
        style={{ flex: 1 }}
      >
        <Animated.View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            opacity: progress,
            backgroundColor: android ? t.scrim : undefined,
          }}
        >
          <Pressable
            testID={`${testID}-backdrop`}
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={onClose}
            style={{ flex: 1 }}
          />
        </Animated.View>
        <Animated.View
          testID={`${testID}-panel`}
          onLayout={(e) => {
            const { width: w, height: h } = e.nativeEvent.layout;
            setSize((s) => (s && s.width === w && s.height === h ? s : { width: w, height: h }));
          }}
          style={panelStyle}
        >
          {android ? (
            <View
              style={{
                borderRadius: 28,
                padding: 16,
                backgroundColor: t.elevated2,
                elevation: 8,
              }}
            >
              {children}
            </View>
          ) : (
            <Glass radius={24} tint={t.glassSheet} style={{ padding: 16 }}>
              {children}
            </Glass>
          )}
        </Animated.View>
      </View>
    </Modal>
  );
}

/**
 * Measures an element in window coordinates so a `TabletPopover` can anchor to
 * it. `<Pressable ref={a.ref} onPress={a.openFor}>` ... `anchor={a.anchor}`
 * `open={a.open}`. `openFor(key?)` measures, then opens.
 */
export function usePopoverAnchor<T extends View = View>(): {
  ref: RefObject<T | null>;
  anchor: Rect | null;
  open: boolean;
  openFor: () => void;
  close: () => void;
} {
  const ref = useRef<T | null>(null);
  const [anchor, setAnchor] = useState<Rect | null>(null);
  const [open, setOpen] = useState(false);
  const openFor = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.measureInWindow((x, y, width, height) => {
      setAnchor({ x, y, width, height });
      setOpen(true);
    });
  }, []);
  const close = useCallback(() => setOpen(false), []);
  return { ref, anchor, open, openFor, close };
}
