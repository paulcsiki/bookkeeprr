import type { ReactNode } from 'react';
import { Animated, Modal, Pressable, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
import { Glass, useKitPlatform } from '@/components/kit';
import { MODAL_ORIENTATIONS } from '@/components/kit/modalOrientations';
import { useOverlayTransition } from '@/components/kit/tablet';
import { useTokens } from '@/theme/ThemeProvider';
import { useWindowSideInsets } from '@/components/SideInsets';
import { fonts, text } from '@/theme/typography';

/** Panel width (dp); never wider than the window minus a 64 dp scrim strip. */
export const SIDE_PANEL_WIDTH = 400;

/**
 * Leading side panel over the reader page (tablet design `SidePanel`): the
 * Contents / Bookmarks surface on tablets and unfolded screens. Slides in from
 * the leading edge over a scrim and light-dismisses. iPad: a glass panel
 * inset 8 with 26 corners and a glass close button. Android: an `elevated`
 * panel with trailing corners 16, a 22px title and a 48dp close button.
 * testIDs: `${testID}` (default `reader-side-panel`), `-panel`, `-scrim`.
 */
export function ReaderSidePanel({
  open,
  onClose,
  title,
  label,
  children,
  testID = 'reader-side-panel',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  label: string;
  children: ReactNode;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const side = useWindowSideInsets();
  const android = useKitPlatform() === 'android';
  const { width, height } = useWindowDimensions();
  const { mounted, progress } = useOverlayTransition(open, 240, 200);
  if (!mounted) return null;

  const panelW = Math.min(SIDE_PANEL_WIDTH, width - 64);
  const slide = progress.interpolate({ inputRange: [0, 1], outputRange: [-panelW - 16, 0] });
  const closeBtn = (
    <Pressable
      testID="reader-side-panel-close"
      accessibilityRole="button"
      accessibilityLabel="Close"
      onPress={onClose}
      style={({ pressed }) => ({
        width: android ? 48 : 36,
        height: android ? 48 : 36,
        borderRadius: 24,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed && android ? t.hover : undefined,
      })}
    >
      {android ? (
        <X size={24} color={t.text} />
      ) : (
        <Glass
          radius={18}
          shadow={false}
          style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}
        >
          <X size={18} color={t.text} />
        </Glass>
      )}
    </Pressable>
  );
  const header = (
    <View
      style={{
        height: 64,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingLeft: 20,
        paddingRight: 8,
      }}
    >
      <Text
        accessibilityRole="header"
        numberOfLines={1}
        style={[
          android ? text.barTitleAndroid : { fontFamily: fonts.sans.semibold, fontSize: 17 },
          { flex: 1, minWidth: 0, color: t.text },
        ]}
      >
        {title}
      </Text>
      {closeBtn}
    </View>
  );
  const inner = (
    <>
      {header}
      <View style={{ flex: 1, minHeight: 0 }}>{children}</View>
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
          testID={`${testID}-panel`}
          style={{
            position: 'absolute',
            left: (android ? 0 : 8) + side.left,
            top: android ? 0 : 8 + insets.top / 2,
            bottom: android ? 0 : 8,
            width: panelW,
            maxHeight: height,
            transform: [{ translateX: slide }],
          }}
        >
          {android ? (
            <View
              style={{
                flex: 1,
                paddingTop: insets.top,
                borderTopRightRadius: 16,
                borderBottomRightRadius: 16,
                backgroundColor: t.elevated,
              }}
            >
              {inner}
            </View>
          ) : (
            <Glass radius={26} tint={t.glassSheet} style={{ flex: 1 }}>
              {inner}
            </Glass>
          )}
        </Animated.View>
      </View>
    </Modal>
  );
}
