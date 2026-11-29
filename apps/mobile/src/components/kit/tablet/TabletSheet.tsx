import type { ReactNode } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { useWindowSideInsets } from '@/components/SideInsets';
import { text } from '@/theme/typography';
import { useLayout } from '@/responsive/useLayout';
import { useKitPlatform } from '../platform';
import { Glass } from '../Glass';
import { Sheet, SheetHeader } from '../Sheet';
import { ToastHost } from '@/components/ToastHost';
import { MODAL_ORIENTATIONS } from '../modalOrientations';
import { useOverlayTransition } from './useOverlayTransition';

/** Modal side sheet widths (dp): standard / wide. */
export const SIDE_SHEET_WIDTH = 420;
export const SIDE_SHEET_WIDE = 560;
/** Form sheet max widths: standard / wide. */
export const FORM_SHEET_WIDTH = 600;
export const FORM_SHEET_WIDE = 760;

export interface TabletSheetProps {
  open: boolean;
  onClose: () => void;
  /** Accessible name of the dialog. */
  label: string;
  title: string;
  sub?: ReactNode | undefined;
  /** Edit sheets: iPad shows X left and a round check right, Android pins Save / Cancel at the bottom. */
  onDone?: (() => void) | undefined;
  doneLabel?: string | undefined;
  doneDisabled?: boolean | undefined;
  /** Wider panel (two-column details). */
  wide?: boolean | undefined;
  /** Lift the panel above the keyboard (sheets with a text input). */
  avoidKeyboard?: boolean | undefined;
  children: ReactNode;
  testID?: string | undefined;
}

/**
 * Tablet sheet (tkit `TSheet`).
 * iPad: centred glass form sheet (34 radius, max 600 / wide 760), scrim, the
 *   phone `SheetHeader` (centred title; X left + round check right for edit
 *   sheets, X right otherwise).
 * Android: M3 modal side sheet from the trailing edge (420 / wide 560 dp,
 *   16dp leading corners, `elevated`), 22px title with a close button, and
 *   the actions (Save, Cancel) pinned at the bottom.
 * Folded phones and the phone class use `AdaptiveSheet` instead, which falls
 * back to the bottom `Sheet`.
 * testIDs: `${testID}` (default `tablet-sheet`), `-panel`, `-scrim`; header
 * buttons `sheet-close`, `sheet-done`, `sheet-cancel`.
 */
export function TabletSheet({
  open,
  onClose,
  label,
  title,
  sub,
  onDone,
  doneLabel,
  doneDisabled,
  wide,
  avoidKeyboard,
  children,
  testID = 'tablet-sheet',
}: TabletSheetProps) {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const side = useWindowSideInsets();
  const android = useKitPlatform() === 'android';
  const { width, height } = useWindowDimensions();
  const { mounted, progress } = useOverlayTransition(open, android ? 260 : 280, 200);
  if (!mounted) return null;

  const scrim = (
    <Animated.View
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        opacity: progress,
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
  );

  if (android) {
    const panelW = Math.min(wide ? SIDE_SHEET_WIDE : SIDE_SHEET_WIDTH, width - 56);
    const slide = progress.interpolate({ inputRange: [0, 1], outputRange: [panelW, 0] });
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
          {scrim}
          <Animated.View
            testID={`${testID}-panel`}
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              right: 0,
              width: panelW,
              borderTopLeftRadius: 16,
              borderBottomLeftRadius: 16,
              backgroundColor: t.elevated,
              transform: [{ translateX: slide }],
            }}
          >
            <KeyboardAvoidingView enabled={!!avoidKeyboard} behavior="padding" style={{ flex: 1 }}>
              <View
                style={{
                  paddingTop: insets.top,
                  height: 84 + insets.top,
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingLeft: 24,
                  paddingRight: 12,
                  gap: 8,
                }}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text
                    accessibilityRole="header"
                    numberOfLines={1}
                    style={[text.barTitleAndroid, { color: t.text }]}
                  >
                    {title}
                  </Text>
                  {typeof sub === 'string' ? (
                    <Text style={[text.bodySm, { color: t.textMuted }]}>{sub}</Text>
                  ) : (
                    sub
                  )}
                </View>
                <Pressable
                  testID="sheet-close"
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                  onPress={onClose}
                  style={({ pressed }) => ({
                    width: 48,
                    height: 48,
                    borderRadius: 24,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: pressed ? t.hover : undefined,
                  })}
                >
                  <X size={24} color={t.text} />
                </Pressable>
              </View>
              <ScrollView
                style={{ flex: 1 }}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 24 }}
              >
                {children}
              </ScrollView>
              {onDone ? (
                <View
                  style={{
                    flexDirection: 'row',
                    gap: 8,
                    paddingHorizontal: 24,
                    paddingTop: 16,
                    paddingBottom: Math.max(insets.bottom, 16),
                    borderTopWidth: 1,
                    borderTopColor: t.border,
                  }}
                >
                  <Pressable
                    testID="sheet-done"
                    accessibilityRole="button"
                    accessibilityState={{ disabled: !!doneDisabled }}
                    disabled={doneDisabled}
                    onPress={onDone}
                    style={{
                      height: 40,
                      paddingHorizontal: 24,
                      borderRadius: 20,
                      justifyContent: 'center',
                      backgroundColor: t.primary,
                      opacity: doneDisabled ? 0.4 : 1,
                    }}
                  >
                    <Text style={[text.label, { fontSize: 14.5, color: t.primaryFg }]}>
                      {doneLabel ?? 'Save'}
                    </Text>
                  </Pressable>
                  <Pressable
                    testID="sheet-cancel"
                    accessibilityRole="button"
                    onPress={onClose}
                    style={({ pressed }) => ({
                      height: 40,
                      paddingHorizontal: 24,
                      borderRadius: 20,
                      justifyContent: 'center',
                      borderWidth: 1,
                      borderColor: t.textMuted,
                      backgroundColor: pressed ? t.hover : undefined,
                    })}
                  >
                    <Text style={[text.label, { fontSize: 14.5, color: t.primary }]}>Cancel</Text>
                  </Pressable>
                </View>
              ) : null}
            </KeyboardAvoidingView>
          </Animated.View>
        </View>
        <ToastHost />
      </Modal>
    );
  }

  const rise = progress.interpolate({ inputRange: [0, 1], outputRange: [48, 0] });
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
        enabled={!!avoidKeyboard}
        behavior="padding"
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          padding: 32,
          paddingLeft: 32 + side.left,
          paddingRight: 32 + side.right,
        }}
      >
        {scrim}
        <Animated.View
          testID={testID}
          accessibilityViewIsModal={open}
          accessibilityLabel={label}
          style={{
            width: '100%',
            maxWidth: wide ? FORM_SHEET_WIDE : FORM_SHEET_WIDTH,
            maxHeight: height - 64,
            opacity: progress,
            transform: [{ translateY: rise }],
          }}
        >
          <Glass
            testID={`${testID}-panel`}
            radius={34}
            tint={t.glassSheet}
            style={{ flexShrink: 1, paddingTop: 12 }}
          >
            <SheetHeader
              title={title}
              sub={sub}
              onClose={onClose}
              onDone={onDone}
              doneLabel={doneLabel}
              doneDisabled={doneDisabled}
            />
            <ScrollView
              style={{ flexShrink: 1 }}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 24, paddingTop: 8 }}
            >
              {children}
            </ScrollView>
          </Glass>
        </Animated.View>
      </KeyboardAvoidingView>
      <ToastHost />
    </Modal>
  );
}

export interface AdaptiveSheetProps extends TabletSheetProps {
  /** Phone bottom sheet only: taller panel (88% of the window). */
  tall?: boolean | undefined;
  /** Phone bottom sheet only: fires once the open slide has finished. */
  onOpened?: (() => void) | undefined;
  /** Phone only: header slot (iOS left without Done, Android before Done). */
  extra?: ReactNode | undefined;
  /** Phone only: the body scrolls by itself, so landscape adds no scroller around it. */
  selfScrolling?: boolean | undefined;
}

/**
 * The sheet screens use: the phone `Sheet` (bottom sheet with a
 * `SheetHeader`) on the phone class and a folded foldable, `TabletSheet` (iPad
 * form sheet / M3 side sheet) on tablets and unfolded screens. Same props, one
 * call site per sheet.
 */
export function AdaptiveSheet({
  tall,
  onOpened,
  extra,
  selfScrolling,
  children,
  ...props
}: AdaptiveSheetProps) {
  const { isTablet } = useLayout();
  if (isTablet) return <TabletSheet {...props}>{children}</TabletSheet>;
  const { open, onClose, label, title, sub, onDone, doneLabel, doneDisabled, avoidKeyboard } =
    props;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      label={label}
      tall={tall}
      avoidKeyboard={avoidKeyboard}
      onOpened={onOpened}
      selfScrolling={selfScrolling}
      testID={props.testID ?? 'sheet'}
      header={
        <SheetHeader
          title={title}
          sub={sub}
          onClose={onClose}
          onDone={onDone}
          doneLabel={doneLabel}
          doneDisabled={doneDisabled}
          extra={extra}
        />
      }
    >
      {children}
    </Sheet>
  );
}
