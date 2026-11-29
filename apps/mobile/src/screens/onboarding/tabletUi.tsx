// Tablet chrome of the onboarding & sign-in flow (MagicPath "Tablet -
// Onboarding & sign-in"): the two-pane split with a drifting cover wall in the
// context pane, the flow pane's bar per platform, the action layout per
// platform and the Android outlined field. The phone frame (`ui.tsx`) is
// unchanged; `OnbScreen` delegates here when the layout class is not `phone`.

import { createContext, useContext, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { BackButton, Button, TextField, useKitPlatform } from '@/components/kit';
import { CoverBand } from '@/components/CoverBand';
import { useOutlineColor } from '@/components/FieldBox';
import { LogoMark } from '@/components/Logo';
import { useFoldPosture } from '@/responsive/useFoldPosture';
import { useLayout } from '@/responsive/useLayout';
import { useTokens } from '@/theme/ThemeProvider';
import { TRANSPARENT } from '@/theme/color';
import { fonts, text } from '@/theme/typography';
import type { ComponentProps } from 'react';

/** Widest the context pane gets in landscape (40% of the window up to this). */
export const ASIDE_MAX = 500;
/** Height of the cover band that replaces the context pane in portrait. */
export const BAND_HEIGHT = 148;

/** What the onboarding frame needs to know about the window and platform. */
export function useOnb() {
  const layout = useLayout();
  const android = useKitPlatform() === 'android';
  return {
    layout,
    tablet: layout.isTablet,
    twoPane: layout.isTablet && layout.twoPane,
    /** Unfolded foldable: the panes are cut exactly at the fold. */
    splitAtFold: layout.splitAtFold,
    android,
    /** Android tablet: outlined fields, pill buttons, M3 bar. */
    m3: layout.isTablet && android,
  };
}

/* ---------- brand ---------- */

/** Logo mark + wordmark (the designs' `Lockup`). */
export function Lockup({ size = 36 }: { size?: number }) {
  const t = useTokens();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <LogoMark size={size} />
      <Text
        style={{
          fontFamily: fonts.display.semibold,
          fontSize: Math.round(size * 0.74),
          letterSpacing: -0.03 * Math.round(size * 0.74),
          color: t.text,
        }}
      >
        bookkeep<Text style={{ color: t.primary }}>rr</Text>
      </Text>
    </View>
  );
}

type FadeStop = [offset: number, opacity: number];

/** Gradient from the page colour over the wall (`horizontal`: leading edge to trailing). */
export function WallFade({
  stops,
  horizontal,
  id,
}: {
  stops: FadeStop[];
  horizontal?: boolean | undefined;
  id: string;
}) {
  const t = useTokens();
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" pointerEvents="none">
      <Defs>
        <LinearGradient
          id={id}
          x1="0"
          y1="0"
          x2={horizontal ? '1' : '0'}
          y2={horizontal ? '0' : '1'}
        >
          {stops.map(([o, a]) => (
            <Stop key={o} offset={o} stopColor={t.bg} stopOpacity={a} />
          ))}
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}

/** Tilted, drifting cover wall (tablet density) with the fade for its place. */
export function CoverWall({ variant }: { variant: 'aside' | 'welcome' }) {
  const { twoPane, splitAtFold } = useOnb();
  const t = useTokens();
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <CoverBand rotation={-12} opacity={1} tileWidth={148} tileGap={16} />
      {variant === 'aside' ? (
        <WallFade
          id="onb-aside-fade"
          stops={[
            [0, 0.45],
            [0.48, 0.78],
            [0.94, 1],
          ]}
        />
      ) : twoPane && splitAtFold ? (
        // Unfolded: the pitch is the right half, so the wall fades to solid
        // from the trailing edge to just past the fold.
        <WallFade
          id="onb-welcome-fade-fold"
          horizontal
          stops={[
            [0, 0.15],
            [0.44, 0.55],
            [0.52, 1],
            [1, 1],
          ]}
        />
      ) : twoPane ? (
        <WallFade
          id="onb-welcome-fade-h"
          horizontal
          stops={[
            [0, 1],
            [0.36, 0.94],
            [0.66, 0.4],
            [1, 0.12],
          ]}
        />
      ) : (
        <>
          <WallFade
            id="onb-welcome-fade-v"
            stops={
              splitAtFold
                ? [
                    [0, 0.45],
                    [0.46, 0.8],
                    [0.86, 1],
                  ]
                : [
                    [0, 0.1],
                    [0.38, 0.72],
                    [0.56, 1],
                  ]
            }
          />
          {splitAtFold ? (
            // Cover wall panels end in a solid band so no cover peeks below the text.
            <View
              testID="onb-wall-band"
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                height: 40,
                backgroundColor: t.bg,
              }}
            />
          ) : null}
        </>
      )}
    </View>
  );
}

/* ---------- split ---------- */

/**
 * Two panes in landscape (context pane leading, the flow trailing); in portrait
 * a cover band above one column. `asideTop` (setup) puts the lockup at the top
 * and `aside` at the bottom of the pane.
 */
export function TabletSplit({
  aside,
  asideTop,
  plain,
  children,
}: {
  aside?: ReactNode;
  asideTop?: boolean | undefined;
  /** No context pane: just the flow pane. */
  plain?: boolean | undefined;
  children: ReactNode;
}) {
  const t = useTokens();
  const { twoPane, layout } = useOnb();
  const fold = useFoldPosture();
  const insets = useSafeAreaInsets();
  // Unfolded: the context pane ends at the fold line (the hinge gap, when the
  // hinge hides part of the screen, stays empty); the window centre otherwise.
  const foldCut = layout.splitAtFold && fold.lineX !== null ? fold.lineX - fold.hingeGap / 2 : null;
  const paneStyle: ViewStyle = twoPane
    ? layout.splitAtFold
      ? { width: foldCut ?? '50%', borderRightWidth: fold.hingeGap > 0 ? 0 : 1 }
      : { width: '40%', maxWidth: ASIDE_MAX, borderRightWidth: 1 }
    : { height: BAND_HEIGHT + insets.top, borderBottomWidth: 1 };
  const pad = twoPane ? 40 : 24;
  if (plain) return <View style={{ flex: 1 }}>{children}</View>;
  return (
    <View style={{ flex: 1, flexDirection: twoPane ? 'row' : 'column' }}>
      <View testID="onb-aside" style={[{ overflow: 'hidden', borderColor: t.border }, paneStyle]}>
        <CoverWall variant="aside" />
        <View
          style={{
            ...(StyleSheet.absoluteFill as object),
            padding: pad,
            paddingTop: asideTop && twoPane ? pad + insets.top : pad,
            justifyContent: asideTop && twoPane ? 'space-between' : 'flex-end',
          }}
        >
          <Lockup size={36} />
          {twoPane && aside ? (
            <View testID="onb-aside-content" style={{ marginTop: asideTop ? 0 : 24 }}>
              {aside}
            </View>
          ) : null}
        </View>
      </View>
      <View
        style={{
          flex: 1,
          minWidth: 0,
          marginLeft: twoPane && layout.splitAtFold ? fold.hingeGap : 0,
        }}
      >
        {children}
      </View>
    </View>
  );
}

/** Muted paragraph for the context pane. */
export function AsideCopy({ children }: { children: ReactNode }) {
  const t = useTokens();
  return (
    <Text style={[text.body, { maxWidth: 340, fontSize: 15, lineHeight: 24, color: t.textMuted }]}>
      {children}
    </Text>
  );
}

/* ---------- bar ---------- */

/** M3 linear progress with the gap and stop dot. */
export function LinearProgress({ value }: { value: number }) {
  const t = useTokens();
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <View
      style={{
        marginHorizontal: 16,
        height: 4,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
      }}
    >
      <View style={{ width: `${pct}%`, height: 4, borderRadius: 2, backgroundColor: t.primary }} />
      <View
        style={{
          flex: 1,
          height: 4,
          borderRadius: 2,
          backgroundColor: t.primary,
          opacity: 0.24,
        }}
      />
      {pct < 100 ? (
        <View
          style={{
            position: 'absolute',
            right: 0,
            width: 4,
            height: 4,
            borderRadius: 2,
            backgroundColor: t.primary,
          }}
        />
      ) : null}
    </View>
  );
}

/**
 * Navigation bar of the flow pane. iPad: round glass chevron, centred title and
 * step segments, trailing actions. Android: M3 small top app bar (arrow, 22px
 * title, "Step n of m") with linear progress underneath.
 */
export function TabletBar({
  onBack,
  title,
  step,
  total,
  right,
  insetTop,
}: {
  onBack?: (() => void) | undefined;
  title?: string | undefined;
  step?: number | undefined;
  total?: number | undefined;
  right?: ReactNode | undefined;
  /** Pad for the status bar (default: only in landscape; portrait has the cover band above). */
  insetTop?: boolean | undefined;
}) {
  const t = useTokens();
  const { android, twoPane } = useOnb();
  const insets = useSafeAreaInsets();
  const top = (insetTop ?? twoPane) ? insets.top : 0;
  const hasStep = step !== undefined && total !== undefined;
  if (android) {
    return (
      <View style={{ paddingTop: top }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            height: 64,
            paddingHorizontal: 8,
          }}
        >
          {onBack ? (
            <BackButton onBack={onBack} testID="onb-back" />
          ) : (
            <View style={{ width: 8 }} />
          )}
          <Text
            numberOfLines={1}
            style={[text.barTitleAndroid, { flex: 1, paddingLeft: 4, color: t.text }]}
          >
            {title}
          </Text>
          {hasStep ? (
            <Text
              style={{
                paddingRight: 12,
                fontFamily: fonts.mono.regular,
                fontSize: 12.5,
                color: t.textMuted,
              }}
            >
              {`Step ${step} of ${total}`}
            </Text>
          ) : null}
          {right}
        </View>
        {hasStep ? (
          <View
            testID="onb-progress"
            accessibilityRole="progressbar"
            accessibilityLabel={`Step ${step} of ${total}`}
            accessibilityValue={{ min: 1, max: total, now: step }}
          >
            <LinearProgress value={step / total} />
          </View>
        ) : null}
      </View>
    );
  }
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingTop: top + 4,
        paddingHorizontal: 20,
        paddingBottom: 8,
      }}
    >
      <View style={{ flex: 1, alignItems: 'flex-start' }}>
        {onBack ? (
          <BackButton onBack={onBack} testID="onb-back" />
        ) : (
          <View style={{ width: 44, height: 44 }} />
        )}
      </View>
      <View style={{ alignItems: 'center' }}>
        {title ? (
          <Text numberOfLines={1} style={[text.barTitle, { color: t.text }]}>
            {title}
          </Text>
        ) : null}
        {hasStep ? (
          <View
            testID="onb-progress"
            accessibilityRole="progressbar"
            accessibilityLabel={`Step ${step} of ${total}`}
            accessibilityValue={{ min: 1, max: total, now: step }}
            style={{ flexDirection: 'row', gap: 4, width: 140, marginTop: 4 }}
          >
            {Array.from({ length: total }, (_, i) => (
              <View
                key={i}
                style={{
                  flex: 1,
                  height: 4,
                  borderRadius: 2,
                  backgroundColor: i < step ? t.primary : t.elevated2,
                }}
              />
            ))}
          </View>
        ) : null}
      </View>
      <View style={{ flex: 1, flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
        {right}
      </View>
    </View>
  );
}

/* ---------- buttons ---------- */

type ButtonProps = ComponentProps<typeof Button>;

/**
 * The onboarding button: the kit `Button` everywhere except on the Android
 * tablet, where it is the M3 pill (filled primary; secondary = outlined pill
 * with primary text; link / ghost = text pill).
 */
export function OnbButton(props: ButtonProps) {
  const { m3 } = useOnb();
  const t = useTokens();
  const outline = useOutlineColor();
  if (!m3) return <Button {...props} />;
  const {
    label,
    variant = 'primary',
    icon: Icon,
    loading,
    disabled,
    style,
    onPress,
    testID,
  } = props;
  const blocked = !!(disabled || loading);
  const filled = variant === 'primary' || variant === 'danger';
  const text_ = variant === 'link' || variant === 'ghost';
  const fg = filled
    ? variant === 'danger'
      ? t.statusFg
      : t.primaryFg
    : variant === 'ghost'
      ? t.textMuted
      : t.primary;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: blocked, busy: !!loading }}
      accessibilityLabel={label}
      disabled={blocked}
      onPress={onPress}
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
          height: text_ ? 40 : 48,
          paddingHorizontal: text_ ? 12 : 24,
          borderRadius: 999,
          backgroundColor: filled
            ? variant === 'danger'
              ? t.err
              : t.primary
            : pressed
              ? t.hover
              : TRANSPARENT,
          borderWidth: variant === 'secondary' || variant === 'outline' ? 1 : 0,
          borderColor: outline,
          opacity: blocked ? 0.4 : pressed && filled ? 0.9 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : Icon ? (
        <View>
          <Icon size={18} color={fg} strokeWidth={2} />
        </View>
      ) : null}
      <Text
        style={{
          fontFamily: fonts.sans.medium,
          fontSize: text_ ? 14.5 : 15,
          letterSpacing: 0.15,
          color: fg,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/**
 * Actions under a form. Phone: a plain gap. iPad: stacked full-width buttons.
 * Android tablet: end-aligned pills, the confirming action last, so pass the
 * primary action first. `between` spreads them to both edges (sign in + change
 * server).
 */
export function Actions({
  children,
  between,
  gap = 10,
  style,
}: {
  children: ReactNode;
  between?: boolean | undefined;
  gap?: number | undefined;
  style?: ViewStyle | undefined;
}) {
  const { m3 } = useOnb();
  return (
    <View
      style={[
        m3
          ? {
              flexDirection: 'row-reverse',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: between ? 'space-between' : 'flex-start',
              gap: 8,
            }
          : { gap },
        style,
      ]}
    >
      {children}
    </View>
  );
}

/* ---------- fields ---------- */

/** Surface behind a field, for the Android outlined label's cut-out. */
export const FieldSurface = createContext<string | undefined>(undefined);

/** `TextField` that becomes the M3 outlined field on the Android tablet. */
export function OnbTextField(props: ComponentProps<typeof TextField>) {
  const { m3 } = useOnb();
  const bg = useContext(FieldSurface);
  return <TextField {...props} outlined={m3} labelBg={bg} />;
}
