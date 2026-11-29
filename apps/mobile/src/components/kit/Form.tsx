import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Minus, Plus } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { Toggle } from '../Toggle';

/**
 * Labelled field wrapper (mock settings / onboarding `Field`): 14px medium
 * label, the control, then an error (red) or a muted hint.
 */
export function Field({
  label,
  hint,
  error,
  children,
  testID,
}: {
  label: string;
  hint?: ReactNode | undefined;
  error?: string | null | undefined;
  children: ReactNode;
  testID?: string | undefined;
}) {
  const t = useTokens();
  return (
    <View testID={testID}>
      <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: t.text }}>{label}</Text>
      <View style={{ marginTop: 8 }}>{children}</View>
      {error ? (
        <Text
          testID={testID ? `${testID}-error` : undefined}
          style={[text.rowSub, { marginTop: 6, fontSize: 13, color: t.err }]}
        >
          {error}
        </Text>
      ) : hint ? (
        <Text style={[text.rowSub, { marginTop: 6, fontSize: 13, color: t.textMuted }]}>
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * Label + hint with a trailing switch (mock settings-library `SwitchRow`).
 * The switch takes the label as its accessible name.
 */
export function SwitchRow({
  label,
  hint,
  on,
  onChange,
  disabled,
  testID,
}: {
  label: string;
  hint?: ReactNode | undefined;
  on: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontFamily: fonts.sans.regular, fontSize: 15, color: t.text }}>{label}</Text>
        {hint ? <Text style={[text.rowSub, { color: t.textMuted }]}>{hint}</Text> : null}
      </View>
      <Toggle
        on={on}
        onChange={onChange}
        disabled={disabled}
        accessibilityLabel={label}
        testID={testID}
      />
    </View>
  );
}

/**
 * Numeric stepper (mock home goal `Stepper`): big display value + unit, then
 * round minus / plus buttons. testIDs `${testID}-dec` / `${testID}-inc`.
 */
export function Stepper({
  value,
  onChange,
  step = 1,
  min = 0,
  max,
  format = String,
  unit,
  label,
  testID = 'stepper',
}: {
  value: number;
  onChange: (v: number) => void;
  step?: number | undefined;
  min?: number | undefined;
  max?: number | undefined;
  format?: ((v: number) => string) | undefined;
  unit?: string | undefined;
  /** Accessible noun, e.g. "daily goal". */
  label: string;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const atMax = max !== undefined && value >= max;
  const btn = (kind: 'dec' | 'inc', disabled: boolean, onPress: () => void) => {
    const Icon = kind === 'dec' ? Minus : Plus;
    return (
      <Pressable
        testID={`${testID}-${kind}`}
        accessibilityRole="button"
        accessibilityLabel={`${kind === 'dec' ? 'Decrease' : 'Increase'} ${label}`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => ({
          width: 44,
          height: 44,
          borderRadius: 22,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: pressed ? t.hover : t.surface,
          opacity: disabled ? 0.3 : 1,
        })}
      >
        <Icon size={18} color={t.text} />
      </Pressable>
    );
  };
  return (
    <View testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View
        style={{ flex: 1, flexDirection: 'row', alignItems: 'baseline' }}
        accessibilityLiveRegion="polite"
      >
        <Text
          testID={`${testID}-value`}
          style={{
            fontFamily: fonts.display.semibold,
            fontSize: 28,
            lineHeight: 32,
            color: t.text,
          }}
        >
          {format(value)}
        </Text>
        {unit ? (
          <Text
            style={{
              marginLeft: 6,
              fontFamily: fonts.sans.regular,
              fontSize: 13.5,
              color: t.textMuted,
            }}
          >
            {unit}
          </Text>
        ) : null}
      </View>
      {btn('dec', value <= min, () => onChange(Math.max(min, value - step)))}
      {btn('inc', atMax, () =>
        onChange(max === undefined ? value + step : Math.min(max, value + step)),
      )}
    </View>
  );
}

/**
 * Floating unsaved-changes bar for settings forms (mock `SaveBar`): appears
 * only when `dirty`; warn dot + "Unsaved changes" (or the red `error`),
 * Discard, and a primary Save that shows a spinner while `saving`.
 * Position it yourself (absolute, above the tab bar). testIDs: `save-bar`,
 * `save-bar-discard`, `save-bar-save`.
 */
export function SaveBar({
  dirty,
  error,
  saving,
  onDiscard,
  onSave,
}: {
  dirty: boolean;
  error?: string | null | undefined;
  saving?: boolean | undefined;
  onDiscard: () => void;
  onSave: () => void;
}) {
  const t = useTokens();
  if (!dirty) return null;
  const blocked = !!error || !!saving;
  return (
    <View
      testID="save-bar"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        padding: 8,
        paddingLeft: 14,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.surface,
        elevation: 12,
      }}
    >
      <View
        style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: error ? t.err : t.warn }}
      />
      <Text
        numberOfLines={2}
        style={{ flex: 1, fontFamily: fonts.sans.medium, fontSize: 13.5, color: t.text }}
      >
        {error ?? 'Unsaved changes'}
      </Text>
      <Pressable
        testID="save-bar-discard"
        accessibilityRole="button"
        onPress={onDiscard}
        style={{ height: 40, paddingHorizontal: 12, justifyContent: 'center' }}
      >
        <Text style={{ fontFamily: fonts.sans.regular, fontSize: 14, color: t.textMuted }}>
          Discard
        </Text>
      </Pressable>
      <Pressable
        testID="save-bar-save"
        accessibilityRole="button"
        accessibilityState={{ disabled: blocked, busy: !!saving }}
        disabled={blocked}
        onPress={onSave}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          height: 40,
          paddingHorizontal: 16,
          borderRadius: 12,
          backgroundColor: t.primary,
          opacity: error ? 0.4 : 1,
        }}
      >
        {saving ? <ActivityIndicator size="small" color={t.primaryFg} /> : null}
        <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 14, color: t.primaryFg }}>
          {saving ? 'Saving' : 'Save'}
        </Text>
      </Pressable>
    </View>
  );
}
