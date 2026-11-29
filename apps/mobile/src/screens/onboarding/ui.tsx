// Shared building blocks of the onboarding & sign-in screens (MagicPath
// "Mobile - Onboarding & sign-in": Screen, H1, ErrorBox, ServerChip, Strength,
// OtpInput, the "or" divider and the icon-tile cards). Onboarding has no tab
// bar or large titles, so it uses this frame rather than the kit `Screen`.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { ChevronRight, Server, type LucideIcon } from 'lucide-react-native';
import { BackButton, Banner } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { TRANSPARENT } from '@/theme/color';
import { TabletBar, TabletSplit, useOnb } from './tabletUi';
import { usePhoneLandscape } from '@/responsive/usePhoneLandscape';
import { useKeyboardUp } from '@/responsive/useKeyboardUp';

export const GUTTER = 20;

/** `https://host:port/path` -> `host:port/path` for display. */
export function hostOf(url: string): string {
  return url.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
}

/** Step progress (mock: 120px row of 4px pills under the bar title). */
export function StepBar({ step, total }: { step: number; total: number }) {
  const t = useTokens();
  return (
    <View
      testID="onb-progress"
      accessibilityRole="progressbar"
      accessibilityLabel={`Step ${step} of ${total}`}
      accessibilityValue={{ min: 1, max: total, now: step }}
      style={{ flexDirection: 'row', gap: 4, width: 120, marginTop: 4 }}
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
  );
}

/**
 * Screen frame (mock `Screen`): top bar with a back button and optional step
 * progress, a scrolling body with a 20px gutter, and an optional footer that
 * sits above the keyboard.
 */
export function OnbScreen({
  onBack,
  step,
  total,
  title,
  right,
  footer,
  children,
  testID,
  center,
  aside,
  asideTop,
  wide,
  plain,
}: {
  onBack?: (() => void) | undefined;
  step?: number | undefined;
  total?: number | undefined;
  title?: string | undefined;
  right?: ReactNode | undefined;
  footer?: ReactNode | undefined;
  children: ReactNode;
  testID: string;
  /** Vertically centre the body (empty / notice states). */
  center?: boolean | undefined;
  /** Tablet landscape: copy / widgets under the lockup in the context pane. */
  aside?: ReactNode | undefined;
  /** Tablet landscape: lockup at the top of the context pane, `aside` at the bottom (setup). */
  asideTop?: boolean | undefined;
  /** Tablet: the 640px column instead of 520px (setup wizard). */
  wide?: boolean | undefined;
  /** Tablet: no context pane, just the flow (offline, camera denied). */
  plain?: boolean | undefined;
}) {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  const { tablet } = useOnb();
  // A phone turned sideways with the keyboard up has about 50 dp left for the
  // form once the header and the pinned footer take theirs: drop the header and
  // let the footer scroll with the form instead.
  const landscape = usePhoneLandscape();
  const keyboardUp = useKeyboardUp();
  const tight = landscape && keyboardUp;
  if (tablet) {
    return (
      <KeyboardAvoidingView
        testID={testID}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, backgroundColor: t.bg }}
      >
        <TabletSplit aside={aside} asideTop={asideTop} plain={plain}>
          <TabletBar
            onBack={onBack}
            step={step}
            total={total}
            title={title}
            right={right}
            insetTop={plain ? true : undefined}
          />
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ flexGrow: 1, alignItems: 'center' }}
          >
            <View
              style={{
                width: '100%',
                maxWidth: wide ? 640 : 520,
                flexGrow: center ? 1 : 0,
                justifyContent: center ? 'center' : 'flex-start',
                paddingHorizontal: 32,
                paddingTop: center ? 0 : 16,
                paddingBottom: 48 + insets.bottom,
              }}
            >
              {children}
              {footer ? <View style={{ marginTop: 32 }}>{footer}</View> : null}
            </View>
          </ScrollView>
        </TabletSplit>
      </KeyboardAvoidingView>
    );
  }
  return (
    <KeyboardAvoidingView
      testID={testID}
      // iOS only: on Android (edge-to-edge) KeyboardAvoidingView left stale
      // padding under the footer after the keyboard closed, and on older
      // Android, where adjustResize still shrinks the window, it lifted twice.
      // So the footer can sit under the keyboard there: every onboarding field
      // instead moves to the next one or does the footer's job with Return
      // (Setup: check the folder / Continue, test a download client), and the
      // last field closes the keyboard.
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ flex: 1, backgroundColor: t.bg }}
    >
      {tight ? null : (
        <View
          testID="onb-header"
          style={{
            paddingTop: insets.top + 4,
            paddingHorizontal: 12,
            paddingBottom: 8,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
          }}
        >
          {onBack ? (
            <BackButton onBack={onBack} testID="onb-back" />
          ) : (
            <View style={{ width: 44, height: 44 }} />
          )}
          <View style={{ flex: 1, minWidth: 0, alignItems: 'center' }}>
            {title ? (
              <Text numberOfLines={1} style={[text.barTitle, { fontSize: 15, color: t.text }]}>
                {title}
              </Text>
            ) : null}
            {step !== undefined && total !== undefined ? (
              <StepBar step={step} total={total} />
            ) : null}
          </View>
          {right ?? <View style={{ width: 44, height: 44 }} />}
        </View>
      )}
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          paddingHorizontal: GUTTER,
          paddingBottom: footer && !tight ? 24 : insets.bottom + 24,
          paddingTop: tight ? insets.top + 8 : 0,
          justifyContent: center ? 'center' : 'flex-start',
        }}
      >
        {children}
        {tight && footer ? (
          <View testID="onb-footer-inline" style={{ marginTop: 16 }}>
            {footer}
          </View>
        ) : null}
      </ScrollView>
      {footer && !tight ? (
        <View
          style={{
            borderTopWidth: 1,
            borderTopColor: t.border,
            backgroundColor: t.bg,
            paddingHorizontal: GUTTER,
            paddingTop: 12,
            paddingBottom: Math.max(insets.bottom, 12),
          }}
        >
          {footer}
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

/** Page heading (mock `H1`): 30px display + 15.5px muted sub. */
export function H1({ children, sub }: { children: ReactNode; sub?: ReactNode | undefined }) {
  const t = useTokens();
  const { tablet, android } = useOnb();
  return (
    <View style={tablet ? { marginBottom: 32 } : { marginTop: 12, marginBottom: 28 }}>
      <Text
        accessibilityRole="header"
        style={{
          fontFamily: tablet && android ? fonts.display.medium : fonts.display.semibold,
          fontSize: tablet ? (android ? 32 : 34) : 30,
          lineHeight: tablet ? 37 : 33,
          letterSpacing: tablet ? -0.7 : -0.6,
          color: t.text,
        }}
      >
        {children}
      </Text>
      {sub ? (
        typeof sub === 'string' ? (
          <Text
            style={[
              text.body,
              {
                fontSize: tablet ? 16 : 15.5,
                lineHeight: tablet ? 26 : 24,
                marginTop: tablet ? 12 : 10,
                color: t.textMuted,
              },
            ]}
          >
            {sub}
          </Text>
        ) : (
          <View style={{ marginTop: tablet ? 12 : 10 }}>{sub}</View>
        )
      ) : null}
    </View>
  );
}

/** Muted body copy that may embed a mono fact (e.g. a host). */
export function Lead({ children }: { children: ReactNode }) {
  const t = useTokens();
  return (
    <Text style={[text.body, { fontSize: 15.5, lineHeight: 24, color: t.textMuted }]}>
      {children}
    </Text>
  );
}

/** Inline mono fact inside running text. */
export function Mono({ children }: { children: ReactNode }) {
  const t = useTokens();
  return <Text style={{ fontFamily: fonts.mono.regular, color: t.text }}>{children}</Text>;
}

/**
 * Solid error alert (mock `ErrorBox`). Bump `shakeKey` to shake it (wrong
 * password); the shake animates a numeric translateX only.
 */
export function ErrorBox({
  title,
  children,
  shakeKey = 0,
  testID = 'onb-error',
}: {
  title?: string | undefined;
  children: ReactNode;
  shakeKey?: number | undefined;
  testID?: string | undefined;
}) {
  const x = useSharedValue(0);
  useEffect(() => {
    if (shakeKey === 0) return;
    x.value = withSequence(
      withTiming(-8, { duration: 50 }),
      withTiming(8, { duration: 70 }),
      withTiming(-5, { duration: 60 }),
      withTiming(5, { duration: 60 }),
      withTiming(0, { duration: 50 }),
    );
  }, [shakeKey, x]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  return (
    <Animated.View style={style} accessibilityRole="alert">
      <Banner tone="err" title={title} testID={testID}>
        {children}
      </Banner>
    </Animated.View>
  );
}

/** Rounded icon tile (mock `grid size-9 rounded-xl bg-card text-primary`). */
export function IconTile({
  icon: Icon,
  size = 36,
  muted,
  tone,
}: {
  icon: LucideIcon;
  size?: number | undefined;
  muted?: boolean | undefined;
  tone?: 'elevated' | 'card' | undefined;
}) {
  const t = useTokens();
  const bordered = tone === 'elevated';
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size >= 56 ? 16 : 12,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: bordered ? t.elevated : t.surface,
        borderWidth: bordered ? 1 : 0,
        borderColor: t.border,
      }}
    >
      <Icon
        size={Math.round(size * 0.48)}
        color={muted ? t.textMuted : t.primary}
        strokeWidth={2}
      />
    </View>
  );
}

/**
 * Icon tile + title + description card (Welcome server card, Not set up
 * checklist, Connected "Make it yours"). Pressable when `onPress` is set.
 */
export function InfoCard({
  icon,
  title,
  desc,
  trailing,
  onPress,
  dashed,
  testID,
  accessibilityLabel,
}: {
  icon?: LucideIcon | undefined;
  title: string;
  desc?: ReactNode | undefined;
  trailing?: ReactNode | undefined;
  onPress?: (() => void) | undefined;
  dashed?: boolean | undefined;
  testID?: string | undefined;
  accessibilityLabel?: string | undefined;
}) {
  const t = useTokens();
  const body = (pressed: boolean) => (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 12,
        padding: 14,
        borderRadius: 16,
        borderWidth: 1,
        borderStyle: dashed ? 'dashed' : 'solid',
        borderColor: t.border,
        backgroundColor: dashed ? TRANSPARENT : pressed ? t.hover : t.elevated,
      }}
    >
      {icon ? <IconTile icon={icon} /> : null}
      <View style={{ flex: 1, minWidth: 0, gap: 2, paddingTop: icon ? 1 : 0 }}>
        <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 14.5, color: t.text }}>
          {title}
        </Text>
        {desc ? (
          typeof desc === 'string' ? (
            <Text style={[text.bodySm, { fontSize: 13, color: t.textMuted }]}>{desc}</Text>
          ) : (
            desc
          )
        ) : null}
      </View>
      {trailing ?? null}
    </View>
  );
  if (!onPress) return <View testID={testID}>{body(false)}</View>;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      onPress={onPress}
    >
      {({ pressed }) => body(pressed)}
    </Pressable>
  );
}

/** Trailing chevron for pressable rows. */
export function Chevron() {
  const t = useTokens();
  return (
    <View style={{ alignSelf: 'center' }}>
      <ChevronRight size={18} color={t.textMuted} />
    </View>
  );
}

/** The server the user is signing in to, with Change (mock `ServerChip`). */
export function ServerChip({ url, onChange }: { url: string; onChange: () => void }) {
  const t = useTokens();
  return (
    <Pressable
      testID="server-chip"
      accessibilityRole="button"
      accessibilityLabel={`Server ${hostOf(url)}. Change`}
      onPress={onChange}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 12,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: pressed ? t.hover : t.elevated,
      })}
    >
      <IconTile icon={Server} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[text.eyebrow, { fontSize: 10.5, color: t.textMuted }]}>Server</Text>
        <Text
          numberOfLines={1}
          style={{ fontFamily: fonts.mono.regular, fontSize: 13.5, color: t.text, marginTop: 2 }}
        >
          {hostOf(url)}
        </Text>
      </View>
      <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: t.primary }}>Change</Text>
    </Pressable>
  );
}

/** "or" divider between the password form and single sign-on. */
export function OrDivider() {
  const t = useTokens();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ flex: 1, height: 1, backgroundColor: t.border }} />
      <Text style={[text.eyebrow, { color: t.textMuted }]}>or</Text>
      <View style={{ flex: 1, height: 1, backgroundColor: t.border }} />
    </View>
  );
}

/** 0..4, same scale as the mock (and close to the web `pw-score`). */
export function passwordScore(p: string): number {
  let s = 0;
  if (p.length >= 8) s++;
  if (p.length >= 12) s++;
  if (/[A-Z]/.test(p) && /[a-z]/.test(p)) s++;
  if (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)) s++;
  return s;
}

/** Four-segment strength meter under a new-password field (mock `Strength`). */
export function Strength({ pw }: { pw: string }) {
  const t = useTokens();
  if (!pw) return null;
  const s = passwordScore(pw);
  const fill = s <= 1 ? t.err : s === 2 ? t.warn : t.ok;
  const label =
    pw.length < 8
      ? `${8 - pw.length} more characters`
      : s <= 1
        ? 'Weak'
        : s === 2
          ? 'Okay'
          : 'Strong';
  return (
    <View style={{ marginTop: 10 }} accessibilityLiveRegion="polite">
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {[0, 1, 2, 3].map((i) => (
          <View
            key={i}
            style={{
              flex: 1,
              height: 6,
              borderRadius: 3,
              backgroundColor: i < s ? fill : t.elevated2,
            }}
          />
        ))}
      </View>
      <Text
        testID="pw-strength"
        style={[text.bodySm, { fontSize: 12.5, marginTop: 6, color: t.textMuted }]}
      >
        {label}
      </Text>
    </View>
  );
}

/**
 * Six-cell one-time code input backed by ONE real TextInput (keeps OS
 * one-time-code autofill working). Cells are decorative.
 */
export function OtpInput({
  value,
  onChange,
  invalid,
  testID = 'input-otp',
}: {
  value: string;
  onChange: (v: string) => void;
  invalid: boolean;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const ref = useRef<TextInput>(null);
  const [focused, setFocused] = useState(true);
  return (
    <Pressable onPress={() => ref.current?.focus()} accessible={false}>
      <View style={{ flexDirection: 'row', gap: 8 }} pointerEvents="none">
        {Array.from({ length: 6 }, (_, i) => {
          const active = focused && (i === value.length || (i === 5 && value.length === 6));
          return (
            <View
              key={i}
              style={{
                flex: 1,
                height: 60,
                marginRight: i === 2 ? 6 : 0,
                borderRadius: 12,
                borderWidth: active ? 2 : 1,
                borderColor: invalid ? t.err : active ? t.primary : t.input,
                backgroundColor: t.sunken,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ fontFamily: fonts.mono.medium, fontSize: 26, color: t.text }}>
                {value[i] ?? ''}
              </Text>
            </View>
          );
        })}
      </View>
      <TextInput
        disableFullscreenUI
        ref={ref}
        testID={testID}
        accessibilityLabel="Authentication code"
        autoFocus
        value={value}
        onChangeText={(v) => onChange(v.replace(/\D/g, '').slice(0, 6))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        maxLength={6}
        caretHidden
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          opacity: 0.02,
          color: TRANSPARENT,
        }}
      />
    </Pressable>
  );
}

/** Small muted paragraph (footers, hints). */
export function Fine({ children, center }: { children: ReactNode; center?: boolean | undefined }) {
  const t = useTokens();
  return (
    <Text
      style={[
        text.bodySm,
        {
          fontSize: 13.5,
          lineHeight: 21,
          color: t.textMuted,
          textAlign: center ? 'center' : 'left',
        },
      ]}
    >
      {children}
    </Text>
  );
}
