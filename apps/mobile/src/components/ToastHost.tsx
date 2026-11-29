import { useEffect } from 'react';
import { View, Text, Pressable } from 'react-native';
import { useWindowSideInsets } from '@/components/SideInsets';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { fonts } from '@/theme/typography';
import { useTokens } from '@/theme/ThemeProvider';
import { useKitPlatform } from './kit/platform';
import { useLayout } from '@/responsive/useLayout';
import { useToasts, dismissToast, type ToastItem, type ToastTone } from '@/state/toastStore';

// Global toast renderer for the queue in `@/state/toastStore` (mock `.toast`).
// Toasts stack near the bottom, above the floating tab bar: a card-surface pill
// for a one-liner, a rounded card when there is a `sub` line or an `action`
// (e.g. Undo). Each auto-dismisses after `durationMs` and dismisses on tap.
// Android shows Material 3 snackbars instead: 12px side margins, 6px corners,
// inverse surface (foreground colour as fill), left-aligned text, sitting just
// above the navigation bar. Renders nothing when the queue is empty.

/** Distance from the bottom safe-area edge (clears the floating tab bar). */
export const TOAST_BOTTOM = 120;
/** Android: the M3 navigation bar's height above the system inset (12 + 64). */
const ANDROID_NAV_BAR = 76;
/** Tablets: iPad pill distance from the bottom; Android snackbar distance and leading offset (rail 96 + 24). */
const TABLET_IOS_BOTTOM = 32;
const TABLET_ANDROID_BOTTOM = 24;
const TABLET_ANDROID_LEADING = 120;
const TABLET_MAX_WIDTH = 560;

function toneColor(tone: ToastTone, t: ReturnType<typeof useTokens>): string {
  switch (tone) {
    case 'ok':
      return t.ok;
    case 'err':
      return t.err;
    case 'info':
    default:
      return t.text;
  }
}

function ToastCard({ item, tablet }: { item: ToastItem; tablet: boolean }) {
  const t = useTokens();
  const m3 = useKitPlatform() === 'android';
  const opacity = useSharedValue(0);
  // Mobile.css: the iOS toast rises 8px over 180ms; the Android snackbar only
  // fades in (bk-fade-in, 160ms).
  const lift = useSharedValue(m3 ? 0 : 8);

  useEffect(() => {
    const easing = Easing.out(Easing.ease);
    opacity.value = withTiming(1, { duration: m3 ? 160 : 180, easing });
    lift.value = withTiming(0, { duration: 180, easing });
  }, [opacity, lift, m3]);

  useEffect(() => {
    const handle = setTimeout(() => dismissToast(item.id), item.durationMs);
    return () => clearTimeout(handle);
  }, [item.id, item.durationMs]);

  const animStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: lift.value }],
  }));
  const rich = !!item.sub || !!item.action;
  // M3 snackbar: inverse surface; the normal tone colours would vanish on it.
  const ink = m3
    ? item.tone === 'info'
      ? t.bg
      : toneColor(item.tone, t)
    : toneColor(item.tone, t);

  return (
    <Animated.View
      style={[
        { alignItems: tablet && m3 ? 'flex-start' : 'center', alignSelf: 'stretch' },
        animStyle,
      ]}
    >
      <View
        testID="toast-card"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          ...(m3
            ? tablet
              ? { width: '100%' as const, maxWidth: TABLET_MAX_WIDTH, borderRadius: 6 }
              : { alignSelf: 'stretch' as const, marginHorizontal: 12, borderRadius: 6 }
            : {
                maxWidth: tablet ? TABLET_MAX_WIDTH : ('92%' as const),
                minWidth: rich && !tablet ? ('88%' as const) : undefined,
                borderWidth: 1,
                borderColor: t.border,
                borderRadius: rich ? 16 : 999,
              }),
          backgroundColor: m3 ? t.text : t.surface,
          minHeight: m3 ? 48 : undefined,
          paddingVertical: rich || m3 ? 8 : 10,
          paddingLeft: 16,
          paddingRight: item.action ? 8 : 16,
          elevation: 8,
        }}
      >
        <Pressable
          testID="toast"
          accessibilityRole="button"
          accessibilityLabel={item.sub ? `${item.message}. ${item.sub}` : item.message}
          accessibilityLiveRegion="polite"
          onPress={() => dismissToast(item.id)}
          style={{ flexShrink: 1, flexGrow: rich || m3 ? 1 : 0, paddingVertical: rich ? 4 : 0 }}
        >
          <Text
            numberOfLines={2}
            style={{
              fontFamily: rich && !m3 ? fonts.sans.semibold : fonts.sans.medium,
              fontSize: rich ? 14 : 13.5,
              color: ink,
            }}
          >
            {item.message}
          </Text>
          {item.sub ? (
            <Text
              style={{
                fontFamily: fonts.sans.regular,
                fontSize: 13,
                color: m3 ? t.bg : t.textMuted,
                opacity: m3 ? 0.8 : 1,
              }}
            >
              {item.sub}
            </Text>
          ) : null}
        </Pressable>
        {item.action ? (
          <Pressable
            testID="toast-action"
            accessibilityRole="button"
            onPress={() => {
              item.action?.onPress();
              dismissToast(item.id);
            }}
            style={{
              height: 36,
              paddingHorizontal: 12,
              borderRadius: 10,
              justifyContent: 'center',
            }}
          >
            <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 13.5, color: t.primary }}>
              {item.action.label}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </Animated.View>
  );
}

export function ToastHost({ bottomOffset }: { bottomOffset?: number }) {
  const toasts = useToasts((s) => s.toasts);
  const insets = useSafeAreaInsets();
  // Real side insets: a toast inside a sheet's Modal is below the zeroed context.
  const sides = useWindowSideInsets();
  const m3 = useKitPlatform() === 'android';
  // Tablets have no bottom tab bar: the iPad pill sits near the bottom, centred;
  // the Android snackbar sits on the leading edge of the content (past the rail).
  const tablet = useLayout().isTablet;
  const bottom =
    bottomOffset !== undefined
      ? insets.bottom + bottomOffset
      : tablet
        ? Math.max(insets.bottom, m3 ? 12 : 0) + (m3 ? TABLET_ANDROID_BOTTOM : TABLET_IOS_BOTTOM)
        : m3
          ? Math.max(insets.bottom, 12) + ANDROID_NAV_BAR + 12
          : insets.bottom + TOAST_BOTTOM;
  // Absolute, outside the app's side-inset wrapper: clear the landscape nav bar.
  const leading = (tablet && m3 ? TABLET_ANDROID_LEADING : 0) + sides.left;

  if (toasts.length === 0) return null;

  return (
    <View
      testID="toast-host"
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        bottom,
        left: leading,
        right: sides.right,
        zIndex: 60,
        alignItems: 'center',
        gap: 8,
      }}
    >
      {toasts.map((item) => (
        <ToastCard key={item.id} item={item} tablet={tablet} />
      ))}
    </View>
  );
}
