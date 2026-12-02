import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  Easing,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, X } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { text } from '@/theme/typography';
import { useKitPlatform } from './platform';
import { Glass } from './Glass';
import { MODAL_ORIENTATIONS } from './modalOrientations';
import { useWindowSideInsets } from '@/components/SideInsets';
import { ToastHost } from '@/components/ToastHost';
import { isPhoneLandscape } from '@/responsive/usePhoneLandscape';

/**
 * Height a sheet may take: its share of the window, but never more than what
 * is left above the keyboard (the keyboard pads the sheet up, so a taller
 * panel would run off the top of a landscape phone).
 */
export function sheetMaxHeight(
  windowHeight: number,
  fraction: number,
  keyboardHeight: number,
): number {
  const share = windowHeight * fraction;
  if (keyboardHeight <= 0) return share;
  return Math.max(120, Math.min(share, windowHeight - keyboardHeight - 8));
}

/**
 * Style for the inner list of a `selfScrolling` sheet that has a pinned footer
 * (header above, button below). The list takes up to `fraction` of the window
 * but SHRINKS to whatever the panel has left after the header and footer: a
 * list with only a `maxHeight` keeps that height in short phone landscape, the
 * panel's own cap then pushes the footer over the last rows and they cannot be
 * scrolled clear of it. Use this instead of a bare `maxHeight`.
 */
export function sheetListStyle(windowHeight: number, fraction: number) {
  return {
    maxHeight: Math.round(windowHeight * fraction),
    minHeight: 72,
    flexGrow: 0,
    flexShrink: 1,
  } as const;
}

/**
 * Where to scroll a sheet body so the focused field is seen and, when it still
 * fits, the primary button below it as well: the very bottom if the field stays
 * in view there, otherwise the field near the top.
 */
export function focusScrollTarget(
  fieldY: number,
  fieldH: number,
  viewH: number,
  contentH: number,
): number {
  const max = Math.max(0, contentH - viewH);
  if (fieldY + fieldH - max <= viewH - 8 && fieldY - max >= 0) return max;
  return Math.min(max, Math.max(0, fieldY - 16));
}

/** Toasts over an open sheet sit this far above the bottom safe-area edge. */
const SHEET_TOAST_BOTTOM = 24;

const DISMISS_DRAG = 90;
// Mobile.css `.anim-up` / `.anim-down` / `.anim-fade` / `.anim-fade-out`.
const EASE_UP = Easing.bezier(0.2, 0.8, 0.2, 1);
const EASE_DOWN = Easing.bezier(0.4, 0, 1, 1);

/**
 * Bottom sheet (mock `Sheet`): a transparent Modal with a fading scrim and a
 * panel that slides up (260ms, ease-out curve), slides back down (220ms)
 * on close, and dismisses when its handle is dragged down past 90px. Max height
 * 80% (88% when `tall`). Android back and the scrim also close it.
 * iOS: partial sheets float inset 8px on glass (radius 34, card 86% over a
 * real blur); `tall` ones dock on `surface` with 28px top corners.
 * Android (M3): always a full-width docked `elevated` sheet, no border.
 * `avoidKeyboard`: lift the panel above the keyboard (sheets with a text input)
 * on both platforms. Android does not resize an edge-to-edge Modal for the
 * keyboard, so without it the panel sat hidden behind the keyboard there.
 * `onOpened`: fires once the open slide has finished. Focus a text input here
 * rather than with `autoFocus`: a keyboard raised while the panel is still
 * sliding in can leave it off-screen on iOS (seen as a dimmed screen with the
 * keyboard up and no sheet).
 * testIDs: `${testID}` (animated wrapper), `${testID}-panel`, `${testID}-kav`,
 * `${testID}-scrim`, `${testID}-handle`.
 */
/** A closing sheet's slide-out plus a margin: when the next sheet may present (iOS). */
export const SHEET_HANDOFF_MS = 320;

/**
 * Run `next` (typically: open another sheet) after the sheet now closing has
 * gone. iOS cannot present a modal while another is still on screen or being
 * dismissed, and silently drops the second one; Android can, so it runs now.
 */
export function useSheetHandoff(): (next: () => void) => void {
  const android = useKitPlatform() === 'android';
  return useCallback(
    (next: () => void) => {
      if (android) next();
      else setTimeout(next, SHEET_HANDOFF_MS);
    },
    [android],
  );
}

export function Sheet({
  open,
  onClose,
  label,
  tall,
  avoidKeyboard,
  onOpened,
  header,
  selfScrolling,
  children,
  testID = 'sheet',
}: {
  open: boolean;
  onClose: () => void;
  /** Accessible name of the dialog. */
  label: string;
  tall?: boolean | undefined;
  avoidKeyboard?: boolean | undefined;
  onOpened?: (() => void) | undefined;
  /** Pinned above the body (stays put while a landscape body scrolls). */
  header?: ReactNode;
  /**
   * The body scrolls by itself (an inner list, a pinned footer): the landscape
   * body scroller is not added around it.
   */
  selfScrolling?: boolean | undefined;
  children: ReactNode;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  // The sheet's Modal is its own window: pad past the landscape nav bar / notch.
  const side = useWindowSideInsets();
  const { width, height } = useWindowDimensions();
  // A phone turned sideways has about 288 dp for the sheet (less with the
  // keyboard up): the body scrolls so no field or button ends up unreachable.
  const scrollBody = isPhoneLandscape(width, height) && !selfScrolling;
  const capHeight = isPhoneLandscape(width, height);
  const [keyboard, setKeyboard] = useState(0);
  const bodyRef = useRef<ScrollView>(null);
  const bodyContentRef = useRef<View>(null);
  const bodyMetrics = useRef({ view: 0, content: 0 });
  // iOS partial sheets float inset with all corners rounded; tall iOS sheets
  // and every Android (M3) sheet dock full width to the bottom edge.
  const android = useKitPlatform() === 'android';
  const floating = !android && !tall;
  const [mounted, setMounted] = useState(open);
  const mountedRef = useRef(mounted);
  mountedRef.current = mounted;
  const slide = useRef(new Animated.Value(open ? 0 : height)).current;
  const scrim = useRef(new Animated.Value(open ? 1 : 0)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onOpenedRef = useRef(onOpened);
  onOpenedRef.current = onOpened;
  // Read through a ref so a height change (rotate, unfold) doesn't rerun the
  // open / close effect: that replayed the slide-in and refired onOpened.
  const heightRef = useRef(height);
  heightRef.current = height;

  // A closed sheet rests just below the window; keep that true when the
  // window resizes. An open one sits at 0, which no resize changes.
  useEffect(() => {
    if (!open && !mountedRef.current) slide.setValue(height);
  }, [open, height, slide]);

  useEffect(() => {
    if (open) {
      setMounted(true);
      slide.setValue(heightRef.current);
      Animated.parallel([
        Animated.timing(slide, {
          toValue: 0,
          duration: 260,
          easing: EASE_UP,
          useNativeDriver: true,
        }),
        Animated.timing(scrim, {
          toValue: 1,
          duration: 160,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished) onOpenedRef.current?.();
      });
      return;
    }
    // A sheet that mounts closed has nothing to animate out.
    if (!mountedRef.current) return;
    Animated.parallel([
      Animated.timing(slide, {
        toValue: heightRef.current,
        duration: 220,
        easing: EASE_DOWN,
        useNativeDriver: true,
      }),
      Animated.timing(scrim, {
        toValue: 0,
        duration: 220,
        easing: Easing.in(Easing.ease),
        useNativeDriver: true,
      }),
      // Only unmount when the close animation actually completed. Reopening
      // mid-close starts new animations on the same values, which stops this one
      // and fires its callback with finished=false; unmounting then would hide
      // the sheet that was just opened.
    ]).start(({ finished }) => {
      if (finished) setMounted(false);
    });
  }, [open, slide, scrim]);

  useEffect(() => {
    if (!open || !avoidKeyboard) {
      setKeyboard(0);
      return;
    }
    let focusTimer: ReturnType<typeof setTimeout> | undefined;
    const show = Keyboard.addListener('keyboardDidShow', (e) => {
      setKeyboard(e.endCoordinates.height);
      // Bring the focused field into view once the panel has resized.
      clearTimeout(focusTimer);
      focusTimer = setTimeout(() => {
        // Guarded: some test doubles of react-native throw from this getter.
        let input: ReturnType<typeof TextInput.State.currentlyFocusedInput>;
        try {
          input = TextInput.State.currentlyFocusedInput?.() ?? null;
        } catch {
          return;
        }
        const content = bodyContentRef.current;
        const scroll = bodyRef.current;
        if (!input || !content || !scroll) return;
        input.measureLayout(
          content,
          (_x, y, _w, h) =>
            scroll.scrollTo({
              y: focusScrollTarget(y, h, bodyMetrics.current.view, bodyMetrics.current.content),
              animated: true,
            }),
          () => undefined,
        );
      }, 120);
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboard(0));
    return () => {
      // A pending scroll must not fire after the sheet (or a test) is gone.
      clearTimeout(focusTimer);
      show.remove();
      hide.remove();
    };
  }, [open, avoidKeyboard]);

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_e, g) => g.dy > 4,
      onPanResponderMove: (_e, g) => slide.setValue(Math.max(0, g.dy)),
      onPanResponderRelease: (_e, g) => {
        if (g.dy > DISMISS_DRAG) onCloseRef.current();
        else Animated.spring(slide, { toValue: 0, useNativeDriver: true }).start();
      },
      onPanResponderTerminate: () =>
        Animated.spring(slide, { toValue: 0, useNativeDriver: true }).start(),
    }),
  ).current;

  if (!mounted) return null;
  const handle = (
    <View
      testID={`${testID}-handle`}
      {...pan.panHandlers}
      style={{ alignItems: 'center', paddingTop: 10, paddingBottom: 6 }}
    >
      <View style={{ width: 40, height: 6, borderRadius: 3, backgroundColor: t.elevated2 }} />
    </View>
  );
  // With the keyboard up there is no room for a pinned header: it scrolls with
  // the body so the field and its button get the space.
  const headerInBody = scrollBody && keyboard > 0;
  // A sheet that scrolls by itself (a list plus a pinned button) cannot move
  // its footer into a scroller, so with the keyboard up in landscape it drops
  // its handle, header and bottom padding: that frees about 100 dp, which is
  // what lets the focused field and the pinned button show together.
  const compact = capHeight && !!selfScrolling && keyboard > 0;
  const body = scrollBody ? (
    <ScrollView
      ref={bodyRef}
      testID={`${testID}-body`}
      style={{ flexShrink: 1 }}
      keyboardShouldPersistTaps="handled"
      bounces={false}
      showsVerticalScrollIndicator={false}
      automaticallyAdjustKeyboardInsets={false}
      onLayout={(e) => {
        bodyMetrics.current.view = e.nativeEvent.layout.height;
      }}
      onContentSizeChange={(_w, h) => {
        bodyMetrics.current.content = h;
      }}
    >
      <View ref={bodyContentRef} collapsable={false}>
        {headerInBody ? header : null}
        {children}
      </View>
    </ScrollView>
  ) : (
    children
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
      <KeyboardAvoidingView
        testID={`${testID}-kav`}
        enabled={!!avoidKeyboard}
        behavior="padding"
        style={{ flex: 1, justifyContent: 'flex-end' }}
      >
        <Animated.View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            opacity: scrim,
            backgroundColor: t.scrim,
          }}
        >
          <Pressable
            testID={`${testID}-scrim`}
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={onClose}
            style={{ flex: 1 }}
          />
        </Animated.View>
        <Animated.View
          testID={testID}
          accessibilityViewIsModal={open}
          accessibilityLabel={label}
          style={{
            maxHeight: sheetMaxHeight(height, tall ? 0.88 : 0.8, capHeight ? keyboard : 0),
            transform: [{ translateY: slide }],
            ...(floating
              ? {
                  marginLeft: Math.max(side.left, 8),
                  marginRight: Math.max(side.right, 8),
                  marginBottom: Math.max(insets.bottom, 8),
                }
              : !android
                ? {
                    marginLeft: side.left,
                    marginRight: side.right,
                  }
                : null),
          }}
        >
          {floating ? (
            // iOS 26 partial sheet: floats inset on glass (card 86% over blur).
            <Glass
              testID={`${testID}-panel`}
              radius={34}
              tint={t.glassSheet}
              style={{ paddingBottom: compact ? 0 : 16, flexShrink: 1 }}
            >
              {compact ? null : handle}
              {headerInBody || compact ? null : header}
              {body}
            </Glass>
          ) : (
            // Docked: tall iOS sheets (card, hairline top, inset clear of
            // notch / foldable sensor strips) and every Android M3 sheet
            // (solid elevated surface, 28dp top corners, no border).
            <View
              testID={`${testID}-panel`}
              style={{
                flexShrink: 1,
                borderTopLeftRadius: 28,
                borderTopRightRadius: 28,
                paddingBottom: compact ? 0 : Math.max(insets.bottom, 16),
                ...(android ? { paddingLeft: side.left, paddingRight: side.right } : null),
                backgroundColor: android ? t.elevated : t.surface,
                ...(android ? null : { borderTopWidth: 1, borderColor: t.border }),
              }}
            >
              {compact ? null : handle}
              {headerInBody || compact ? null : header}
              {body}
            </View>
          )}
        </Animated.View>
      </KeyboardAvoidingView>
      {/* The Modal is its own window above the app-level ToastHost: toasts
          raised while the sheet is open (e.g. a grab conflict) show here. */}
      <ToastHost bottomOffset={SHEET_TOAST_BOTTOM} />
    </Modal>
  );
}

/**
 * Sheet header per platform (mock `SheetHeader`).
 * iOS 26: centred 17px title; a round glass X closes. Edit sheets (`onDone`)
 *   put the X on the left (Cancel) and a round primary check on the right.
 * Android (M3): left-aligned 22px title, no close button (drag, scrim or back
 *   dismisses); a confirm action is a primary text button on the right.
 * `extra` is a slot: iOS left when there is no Done, Android before Done.
 * testIDs: `sheet-close`, `sheet-done`.
 */
export function SheetHeader({
  title,
  sub,
  onClose,
  onDone,
  doneLabel = 'Done',
  doneDisabled,
  extra,
}: {
  title: string;
  sub?: ReactNode | undefined;
  onClose: () => void;
  onDone?: (() => void) | undefined;
  doneLabel?: string | undefined;
  doneDisabled?: boolean | undefined;
  extra?: ReactNode | undefined;
}) {
  const t = useTokens();
  const android = useKitPlatform() === 'android';
  const subNode =
    sub == null ? null : typeof sub === 'string' ? (
      <Text
        style={[
          text.bodySm,
          {
            marginTop: android ? 4 : 6,
            fontSize: android ? 14 : 13.5,
            textAlign: android ? 'left' : 'center',
            color: t.textMuted,
          },
        ]}
      >
        {sub}
      </Text>
    ) : (
      sub
    );

  if (android) {
    return (
      <View style={{ paddingHorizontal: 24, paddingTop: 4, paddingBottom: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40 }}>
          <Text
            accessibilityRole="header"
            style={[text.barTitleAndroid, { flex: 1, color: t.text }]}
          >
            {title}
          </Text>
          {extra}
          {onDone ? (
            <Pressable
              testID="sheet-done"
              accessibilityRole="button"
              accessibilityState={{ disabled: !!doneDisabled }}
              disabled={doneDisabled}
              onPress={onDone}
              style={{
                height: 40,
                paddingHorizontal: 12,
                borderRadius: 20,
                justifyContent: 'center',
                opacity: doneDisabled ? 0.4 : 1,
              }}
            >
              <Text style={[text.label, { fontSize: 14.5, color: t.primary }]}>{doneLabel}</Text>
            </Pressable>
          ) : null}
        </View>
        {subNode}
      </View>
    );
  }

  const circle = {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  };
  const closeBtn = (label: string) => (
    <Pressable
      testID="sheet-close"
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onClose}
    >
      <Glass radius={18} shadow={false} style={circle}>
        <X size={18} color={t.text} />
      </Glass>
    </Pressable>
  );
  return (
    <View style={{ paddingHorizontal: 16, paddingTop: 4, paddingBottom: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ width: 44, alignItems: 'flex-start' }}>
          {onDone ? closeBtn('Cancel') : extra}
        </View>
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={[text.barTitle, { flex: 1, textAlign: 'center', color: t.text }]}
        >
          {title}
        </Text>
        <View style={{ width: 44, alignItems: 'flex-end' }}>
          {onDone ? (
            <Pressable
              testID="sheet-done"
              accessibilityRole="button"
              accessibilityLabel={doneLabel}
              accessibilityState={{ disabled: !!doneDisabled }}
              disabled={doneDisabled}
              onPress={onDone}
              style={{
                ...circle,
                backgroundColor: t.primary,
                opacity: doneDisabled ? 0.4 : 1,
              }}
            >
              <Check size={18} color={t.primaryFg} strokeWidth={2.6} />
            </Pressable>
          ) : (
            closeBtn('Close')
          )}
        </View>
      </View>
      {onDone && extra ? <View style={{ marginTop: 4, alignItems: 'center' }}>{extra}</View> : null}
      {subNode}
    </View>
  );
}
