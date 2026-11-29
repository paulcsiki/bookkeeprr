import type { ReactNode } from 'react';
import { Animated, KeyboardAvoidingView, Modal, Pressable, Text, View } from 'react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { useWindowSideInsets } from '@/components/SideInsets';
import { fonts, text } from '@/theme/typography';
import { useKitPlatform } from '../platform';
import { Glass } from '../Glass';
import { MODAL_ORIENTATIONS } from '../modalOrientations';
import { useOverlayTransition } from './useOverlayTransition';

/**
 * Confirm / prompt dialog (tkit `TDialog`).
 * iPad: centred alert (glass, 30 radius, max 340): centred title and body, two
 *   capsule buttons (Cancel on `elevated2`, the confirm solid primary or, for
 *   `danger`, solid err).
 * Android: M3 basic dialog (28 radius, `elevated2`, max 440): 24px headline,
 *   end-aligned text buttons, the confirm in primary (or err).
 * `children` (a field) goes between the body and the buttons. `busy` swaps the
 * confirm label for an ellipsis and disables it. testIDs: `${testID}` (default
 * `tablet-dialog`), `-cancel`, `-confirm`.
 */
export function TabletDialog({
  open,
  onClose,
  title,
  body,
  children,
  confirm,
  cancel = 'Cancel',
  onConfirm,
  confirmDisabled,
  danger,
  busy,
  testID = 'tablet-dialog',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  body?: ReactNode | undefined;
  children?: ReactNode | undefined;
  confirm: string;
  cancel?: string | undefined;
  onConfirm: () => void;
  confirmDisabled?: boolean | undefined;
  danger?: boolean | undefined;
  busy?: boolean | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const side = useWindowSideInsets();
  const android = useKitPlatform() === 'android';
  const { mounted, progress } = useOverlayTransition(open, 200, 160);
  if (!mounted) return null;

  const disabled = !!confirmDisabled || !!busy;
  const label = busy ? '...' : confirm;
  const bodyNode =
    body == null ? null : typeof body === 'string' ? (
      <Text
        style={[
          text.bodySm,
          {
            marginTop: 8,
            fontSize: 14,
            lineHeight: android ? 21 : 19,
            textAlign: android ? 'left' : 'center',
            color: t.textMuted,
          },
        ]}
      >
        {body}
      </Text>
    ) : (
      <View style={{ marginTop: 8 }}>{body}</View>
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
        behavior="padding"
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          paddingTop: 24,
          paddingBottom: 24,
          paddingLeft: 24 + side.left,
          paddingRight: 24 + side.right,
        }}
      >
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
            testID={`${testID}-backdrop`}
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={onClose}
            style={{ flex: 1 }}
          />
        </Animated.View>
        <Animated.View
          testID={testID}
          accessibilityViewIsModal={open}
          accessibilityRole="alert"
          accessibilityLabel={title}
          style={{
            width: '100%',
            maxWidth: android ? 440 : 340,
            opacity: progress,
            transform: [
              { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) },
            ],
          }}
        >
          {android ? (
            <View style={{ borderRadius: 28, padding: 24, backgroundColor: t.elevated2 }}>
              <Text
                accessibilityRole="header"
                style={{
                  fontFamily: fonts.sans.regular,
                  fontSize: 24,
                  lineHeight: 30,
                  color: t.text,
                }}
              >
                {title}
              </Text>
              {bodyNode}
              {children ? <View style={{ marginTop: 16 }}>{children}</View> : null}
              <View
                style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 4, marginTop: 24 }}
              >
                <Pressable
                  testID={`${testID}-cancel`}
                  accessibilityRole="button"
                  onPress={onClose}
                  style={({ pressed }) => ({
                    height: 40,
                    paddingHorizontal: 12,
                    borderRadius: 20,
                    justifyContent: 'center',
                    backgroundColor: pressed ? t.hover : undefined,
                  })}
                >
                  <Text style={[text.label, { fontSize: 14.5, color: t.primary }]}>{cancel}</Text>
                </Pressable>
                <Pressable
                  testID={`${testID}-confirm`}
                  accessibilityRole="button"
                  accessibilityState={{ disabled }}
                  disabled={disabled}
                  onPress={onConfirm}
                  style={({ pressed }) => ({
                    height: 40,
                    paddingHorizontal: 12,
                    borderRadius: 20,
                    justifyContent: 'center',
                    opacity: disabled ? 0.4 : 1,
                    backgroundColor: pressed ? t.hover : undefined,
                  })}
                >
                  <Text style={[text.label, { fontSize: 14.5, color: danger ? t.err : t.primary }]}>
                    {label}
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <Glass radius={30} tint={t.glassSheet} style={{ padding: 20 }}>
              <Text
                accessibilityRole="header"
                style={[text.barTitle, { textAlign: 'center', color: t.text }]}
              >
                {title}
              </Text>
              {bodyNode}
              {children ? <View style={{ marginTop: 16 }}>{children}</View> : null}
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 20 }}>
                <Pressable
                  testID={`${testID}-cancel`}
                  accessibilityRole="button"
                  onPress={onClose}
                  style={{
                    flex: 1,
                    height: 44,
                    borderRadius: 22,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: t.elevated2,
                  }}
                >
                  <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 15, color: t.text }}>
                    {cancel}
                  </Text>
                </Pressable>
                <Pressable
                  testID={`${testID}-confirm`}
                  accessibilityRole="button"
                  accessibilityState={{ disabled }}
                  disabled={disabled}
                  onPress={onConfirm}
                  style={{
                    flex: 1,
                    height: 44,
                    borderRadius: 22,
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: disabled ? 0.4 : 1,
                    backgroundColor: danger ? t.err : t.primary,
                  }}
                >
                  <Text
                    style={{
                      fontFamily: fonts.sans.semibold,
                      fontSize: 15,
                      color: danger ? t.errOn : t.primaryFg,
                    }}
                  >
                    {label}
                  </Text>
                </Pressable>
              </View>
            </Glass>
          )}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
