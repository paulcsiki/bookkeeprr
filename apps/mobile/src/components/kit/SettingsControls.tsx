import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Clipboard,
  Keyboard,
  Platform,
  Pressable,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertTriangle,
  Check,
  CircleCheck,
  Copy,
  Eye,
  EyeOff,
  Minus,
  Plus,
  RefreshCw,
} from 'lucide-react-native';
import type { ContentType } from '@/api/schemas';
import { toast } from '@/state/toastStore';
import { useTokens } from '@/theme/ThemeProvider';
import { TRANSPARENT } from '@/theme/color';
import { fonts, text } from '@/theme/typography';
import { Field } from './Form';
import { useKitPlatform } from './platform';
import { useTabBarInset } from './TabBarInset';
import { typeColor } from './TypePill';

/**
 * Shared settings controls, ported from the mock's `sctl.tsx` (the Sources and
 * Server designs). The Library, Sources and Server settings screens use these
 * as they are; `Card` (action, warn), `Field`, `SwitchRow`, `SaveBar` and
 * `Segmented` live in their own kit files.
 */

export const CONTENT_TYPES: readonly ContentType[] = ['manga', 'comic', 'novel', 'ebook', 'audio'];

/** Plural display names used in settings ("Comics", "Light novels"). */
export const TYPE_PLURAL: Record<ContentType, string> = {
  manga: 'Manga',
  comic: 'Comics',
  novel: 'Light novels',
  ebook: 'eBooks',
  audio: 'Audiobooks',
};

/** Intro paragraph under a settings page title (mock `Lead`). */
export function Lead({ children, testID }: { children: ReactNode; testID?: string | undefined }) {
  const t = useTokens();
  return (
    <Text
      testID={testID}
      style={[text.body, { marginTop: 4, fontSize: 14, lineHeight: 22, color: t.textMuted }]}
    >
      {children}
    </Text>
  );
}

/**
 * Fixed-width numeric stepper (mock settings `Stepper`): the label (and hint or
 * error) on the left, a 172-wide control on the right with round minus / plus,
 * an editable mono value and a 52-wide unit. Values clamp to [min, max] and
 * round to one decimal. Typing is free until the field loses focus; a value
 * already in range is reported as you type. testIDs: `${testID}-dec`,
 * `${testID}-inc`, `${testID}-input`.
 */
export function NumberStepper({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  unit,
  hint,
  error,
  disabled,
  testID = 'number-stepper',
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step?: number | undefined;
  unit?: string | undefined;
  hint?: string | undefined;
  error?: string | null | undefined;
  disabled?: boolean | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v * 10) / 10));
  const [draft, setDraft] = useState<string | null>(null);
  const parse = (s: string): number | null => {
    const n = Number(s.trim().replace(',', '.'));
    return s.trim() === '' || Number.isNaN(n) ? null : n;
  };
  const edit = (s: string) => {
    setDraft(s);
    const n = parse(s);
    if (n !== null && n >= min && n <= max) onChange(clamp(n));
  };
  const finish = () => {
    if (draft === null) return;
    const n = parse(draft);
    setDraft(null);
    if (n !== null) onChange(clamp(n));
  };
  const btn = (kind: 'dec' | 'inc') => {
    const off = disabled || (kind === 'dec' ? value <= min : value >= max);
    const Icon = kind === 'dec' ? Minus : Plus;
    return (
      <Pressable
        testID={`${testID}-${kind}`}
        accessibilityRole="button"
        accessibilityLabel={`${kind === 'dec' ? 'Decrease' : 'Increase'} ${label}`}
        accessibilityState={{ disabled: off }}
        disabled={off}
        onPress={() => onChange(clamp(value + (kind === 'dec' ? -step : step)))}
        style={{
          width: 40,
          height: 40,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: off ? 0.3 : 1,
        }}
      >
        <Icon size={16} color={t.text} />
      </Pressable>
    );
  };
  return (
    <View testID={testID} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[text.body, { fontSize: 15, color: t.text }]}>{label}</Text>
        {error || hint ? (
          <Text style={[text.rowSub, { color: error ? t.err : t.textMuted }]}>{error ?? hint}</Text>
        ) : null}
      </View>
      <View
        style={{
          width: 172,
          flexDirection: 'row',
          alignItems: 'center',
          borderRadius: 12,
          borderWidth: 1,
          borderColor: error ? t.err : t.border,
          backgroundColor: t.sunken,
          opacity: disabled ? 0.5 : 1,
        }}
      >
        {btn('dec')}
        <TextInput
          disableFullscreenUI
          testID={`${testID}-input`}
          accessibilityLabel={label}
          editable={!disabled}
          keyboardType="decimal-pad"
          value={draft ?? String(value)}
          onChangeText={edit}
          onBlur={finish}
          onSubmitEditing={finish}
          selectTextOnFocus
          style={{
            flex: 1,
            minWidth: 0,
            paddingVertical: 0,
            textAlign: 'right',
            fontFamily: fonts.mono.regular,
            fontSize: 15,
            color: t.text,
          }}
        />
        <Text
          numberOfLines={1}
          style={{
            width: 52,
            paddingLeft: 6,
            fontFamily: fonts.mono.regular,
            fontSize: 11,
            color: t.textMuted,
          }}
        >
          {unit ?? ''}
        </Text>
        {btn('inc')}
      </View>
    </View>
  );
}

/**
 * A stored secret (API key, password, token) the server never sends back
 * (mock `Secret`). While `stored` and not replacing it reads "Stored encrypted"
 * with a Replace action; replacing shows a masked field with show / hide and
 * Cancel, and the stored value stays until a new one is saved. `value` is the
 * new value being typed ('' = keep). testIDs: `${testID}-stored`,
 * `-replace`, `-input`, `-reveal`, `-cancel`.
 */
const MASK_CHAR = '\u2022';

/**
 * What a SecretField holds. `token` (API keys, webhook URLs, client secrets:
 * pasted from a password manager, rotatable) is a plain input that masks itself,
 * because a filled `secureTextEntry` field makes iOS offer "Save Password?" when
 * the screen goes away. `password` (a real, human-chosen account password) keeps
 * the platform secure field: no third-party keyboards, no learning, no copy.
 */
export type SecretKind = 'token' | 'password';

export function SecretField({
  label,
  stored,
  value,
  onChangeText,
  hint,
  placeholder,
  testID = 'secret',
  kind = 'token',
}: {
  kind?: SecretKind;
  label: string;
  stored: boolean;
  value: string;
  onChangeText: (v: string) => void;
  hint?: string | undefined;
  placeholder?: string | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const [editing, setEditing] = useState(!stored);
  const [show, setShow] = useState(false);
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<TextInput>(null);
  // Tokens never use secureTextEntry: iOS treats a filled secure field as a login password
  // and offers "Save Password?" when the screen goes away, and no content type
  // stops it. The field is a plain input that masks itself: the real value is
  // shown while it is revealed or focused (so insert, delete, paste and a
  // mid-string cursor all edit the real text) and bullets are drawn only when
  // the field is idle.
  const isPassword = kind === 'password';
  // Tokens: real text while revealed or focused, bullets when idle. Passwords:
  // the secure field does the masking (only `show` reveals it).
  const plain = isPassword ? show : show || focused;
  const shown = isPassword || plain ? value : MASK_CHAR.repeat(value.length);
  // Swapping bullets for the real text can leave the caret mid-string: put it at
  // the end once, right after focus, then let the platform own it again.
  const [selection, setSelection] = useState<{ start: number; end: number } | undefined>();
  // A secret saved while editing becomes "stored": fall back to the read-only row.
  const prevStored = useRef(stored);
  useEffect(() => {
    if (stored && !prevStored.current) {
      setEditing(false);
      setShow(false);
    }
    if (!stored) setEditing(true);
    prevStored.current = stored;
  }, [stored]);
  return (
    <Field
      label={label}
      hint={editing && stored ? 'The current value stays until you save a new one.' : hint}
    >
      {!editing ? (
        <View
          testID={`${testID}-stored`}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            height: 48,
            paddingHorizontal: 14,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: t.border,
            backgroundColor: t.elevated,
          }}
        >
          <CircleCheck size={16} color={t.ok} />
          <Text style={[text.body, { flex: 1, fontSize: 14.5, color: t.text }]}>
            Stored encrypted
          </Text>
          <Pressable
            testID={`${testID}-replace`}
            accessibilityRole="button"
            accessibilityLabel={`Replace ${label}`}
            hitSlop={8}
            onPress={() => setEditing(true)}
          >
            <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: t.primary }}>
              Replace
            </Text>
          </Pressable>
        </View>
      ) : (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            height: 48,
            paddingLeft: 14,
            paddingRight: 4,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: focused ? t.primary : t.input,
            backgroundColor: t.sunken,
          }}
        >
          <TextInput
            disableFullscreenUI
            testID={`${testID}-input`}
            // Masked: say it is hidden and expose only a length, never the
            // bullets. Focused or revealed the value is spoken as usual.
            accessibilityLabel={plain || isPassword ? label : `${label}, hidden`}
            {...(!plain && !isPassword && value
              ? { accessibilityValue: { text: `${value.length} characters` } }
              : {})}
            ref={inputRef}
            value={shown}
            onChangeText={onChangeText}
            onFocus={() => {
              setFocused(true);
              if (!isPassword) setSelection({ start: value.length, end: value.length });
            }}
            onSelectionChange={() => setSelection(undefined)}
            onBlur={() => {
              setFocused(false);
              setSelection(undefined);
            }}
            selection={selection}
            secureTextEntry={isPassword && !show}
            keyboardType={!isPassword && Platform.OS === 'android' ? 'visible-password' : 'default'}
            importantForAutofill="no"
            // An API key or token is not a password: iOS must not offer to save
            // it to the keychain ("Save Password?") or to suggest a strong one.
            autoComplete="off"
            textContentType="none"
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            contextMenuHidden={isPassword ? !show : !plain}
            placeholder={stored ? 'New value' : (placeholder ?? 'Not set')}
            placeholderTextColor={t.textMuted}
            style={{
              flex: 1,
              minWidth: 0,
              paddingVertical: 0,
              fontFamily: fonts.sans.regular,
              fontSize: 16,
              color: t.text,
            }}
          />
          <Pressable
            testID={`${testID}-reveal`}
            accessibilityRole="button"
            accessibilityLabel={plain ? `Hide ${label}` : `Show ${label}`}
            onPress={() => {
              // Hide = mask now: clear the reveal flag and leave the field so
              // the focused-plain rule does not keep it readable.
              if (plain) {
                setShow(false);
                if (!isPassword) inputRef.current?.blur();
              } else {
                setShow(true);
              }
            }}
            style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
          >
            {plain ? (
              <EyeOff size={16} color={t.textMuted} />
            ) : (
              <Eye size={16} color={t.textMuted} />
            )}
          </Pressable>
          {stored ? (
            <Pressable
              testID={`${testID}-cancel`}
              accessibilityRole="button"
              onPress={() => {
                setEditing(false);
                setShow(false);
                onChangeText('');
              }}
              style={{ paddingHorizontal: 8, height: 40, justifyContent: 'center' }}
            >
              <Text style={{ fontFamily: fonts.sans.regular, fontSize: 13.5, color: t.textMuted }}>
                Cancel
              </Text>
            </Pressable>
          ) : null}
        </View>
      )}
    </Field>
  );
}

export type TestStatus = 'idle' | 'busy' | 'ok' | 'fail';

/**
 * "Test connection" style button with its result (mock `TestBtn`). State lives
 * in the screen: pass `status` and run the request in `onPress`. testIDs:
 * `${testID}` (button), `${testID}-ok`, `${testID}-fail`.
 */
export function TestButton({
  label,
  status,
  onPress,
  okMessage,
  failMessage,
  disabled,
  testID = 'test-button',
}: {
  label: string;
  status: TestStatus;
  onPress: () => void;
  okMessage: string;
  failMessage: string;
  disabled?: boolean | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const busy = status === 'busy';
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityState={{ disabled: busy || !!disabled, busy }}
        disabled={busy || disabled}
        onPress={onPress}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          height: 44,
          paddingHorizontal: 16,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: pressed ? t.hover : t.elevated,
          opacity: disabled ? 0.45 : 1,
        })}
      >
        {busy ? (
          <ActivityIndicator size="small" color={t.text} />
        ) : (
          <RefreshCw size={16} color={t.text} />
        )}
        <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14.5, color: t.text }}>
          {busy ? 'Testing...' : label}
        </Text>
      </Pressable>
      {status === 'ok' ? (
        <View
          testID={`${testID}-ok`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
        >
          <CircleCheck size={16} color={t.ok} />
          <Text style={{ fontFamily: fonts.sans.regular, fontSize: 13.5, color: t.ok }}>
            {okMessage}
          </Text>
        </View>
      ) : null}
      {status === 'fail' ? (
        <View
          testID={`${testID}-fail`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
        >
          <AlertTriangle size={16} color={t.err} />
          <Text style={{ fontFamily: fonts.sans.regular, fontSize: 13.5, color: t.err }}>
            {failMessage}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Content-type multi-select (mock `TypeChips`): a chip per type, solid type
 * colour with a check when on. Android uses 8dp chips (M3), iOS pills.
 * testIDs: `${testID}-${type}`.
 */
export function TypeChips({
  value,
  onChange,
  label,
  types = CONTENT_TYPES,
  testID = 'type-chips',
}: {
  value: ReadonlySet<ContentType>;
  onChange: (next: Set<ContentType>) => void;
  label: string;
  types?: readonly ContentType[] | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const android = useKitPlatform() === 'android';
  return (
    <Field label={label} testID={testID}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {types.map((type) => {
          const on = value.has(type);
          return (
            <Pressable
              key={type}
              testID={`${testID}-${type}`}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              onPress={() => {
                const next = new Set(value);
                if (on) next.delete(type);
                else next.add(type);
                onChange(next);
              }}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                height: 36,
                paddingHorizontal: 12,
                borderRadius: android ? 8 : 999,
                borderWidth: 1,
                borderColor: on ? TRANSPARENT : t.border,
                backgroundColor: on ? typeColor(t, type) : t.elevated,
              }}
            >
              {on ? <Check size={14} color={t.statusFg} strokeWidth={3} /> : null}
              <Text
                style={{
                  fontFamily: fonts.sans.medium,
                  fontSize: 13.5,
                  color: on ? t.statusFg : t.text,
                }}
              >
                {TYPE_PLURAL[type]}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </Field>
  );
}

/**
 * Dirty tracking for settings forms (mock `useDirty`). `v` is the working copy,
 * `set` merges a patch, `dirty` compares with the saved copy (JSON equality, so
 * keep values serialisable: arrays, not Sets), `discard` restores it, `commit`
 * makes the working copy the saved one, `rebase` replaces both (server data
 * arrived or changed while the form is clean).
 */
export function useDirty<T extends object>(init: T) {
  const [v, setV] = useState<T>(init);
  const [base, setBase] = useState<T>(init);
  return {
    v,
    set: (patch: Partial<T>) => setV((cur) => ({ ...cur, ...patch })),
    dirty: JSON.stringify(v) !== JSON.stringify(base),
    discard: () => setV(base),
    commit: () => setBase(v),
    rebase: (next: T) => {
      setV(next);
      setBase(next);
    },
  };
}

/**
 * Pins its children above the tab bar / system nav at the screen's bottom edge
 * (mock `absolute inset-x-0 bottom-[112px]`) and lifts them over the keyboard.
 * Used for the unsaved-changes `SaveBar`; `Screen` renders it for its
 * `floating` prop. testID `floating-bar`.
 */
export function FloatingBar({
  children,
  testID = 'floating-bar',
}: {
  children: ReactNode;
  testID?: string | undefined;
}) {
  const insets = useSafeAreaInsets();
  const shell = useTabBarInset();
  // A save bar mounts on the first keystroke, after the keyboard's show event:
  // start from a keyboard that is already open.
  const [keyboard, setKeyboard] = useState(() =>
    Keyboard.isVisible() ? (Keyboard.metrics()?.height ?? 0) : 0,
  );
  useEffect(() => {
    // Lift after the keyboard has settled (`keyboardDidShow`), not on
    // `keyboardWillShow`: on iOS 27 lifting mid-animation leaves UIKit's
    // accessibility frame for the floating bar at its pre-keyboard position.
    const show = Keyboard.addListener('keyboardDidShow', (e) =>
      setKeyboard(e.endCoordinates.height),
    );
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboard(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  // Android edge-to-edge reports the keyboard without the navigation bar under
  // it, while this view reaches the screen edge: add the bar back.
  const navUnderKeyboard = useKitPlatform() === 'android' ? insets.bottom : 0;
  const base = shell ? (shell.overlay > 0 ? shell.overlay + 10 : 16) : 16 + insets.bottom;
  return (
    <View
      testID={testID}
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: 12,
        right: 12,
        bottom: keyboard > 0 ? keyboard + navUnderKeyboard + 8 : base,
        zIndex: 30,
      }}
    >
      {children}
    </View>
  );
}

/**
 * Mono value in a `sunken` box with a copy button (mock copy rows: setup key,
 * new API key, MCP address). Copies with the system clipboard and toasts
 * "Copied" unless `onCopy` replaces that. testIDs: `${testID}`,
 * `${testID}-copy`.
 */
export function CodeBox({
  value,
  copyLabel,
  onCopy,
  wrap,
  testID = 'code-box',
}: {
  value: string;
  /** Accessible name of the copy button, e.g. "Copy key". */
  copyLabel: string;
  onCopy?: (() => void) | undefined;
  /** Wrap long values (keys) instead of truncating (addresses). */
  wrap?: boolean | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  return (
    <View
      testID={testID}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        padding: 6,
        paddingLeft: 12,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.sunken,
      }}
    >
      <Text
        selectable
        numberOfLines={wrap ? undefined : 1}
        style={{
          flex: 1,
          minWidth: 0,
          fontFamily: fonts.mono.regular,
          fontSize: 13,
          color: t.text,
        }}
      >
        {value}
      </Text>
      <Pressable
        testID={`${testID}-copy`}
        accessibilityRole="button"
        accessibilityLabel={copyLabel}
        onPress={
          onCopy ??
          (() => {
            Clipboard.setString(value);
            toast({ message: 'Copied' });
          })
        }
        style={{
          width: 40,
          height: 40,
          borderRadius: 8,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: t.elevated,
        }}
      >
        <Copy size={16} color={t.text} />
      </Pressable>
    </View>
  );
}

/**
 * Small text action for a row's trailing slot ("Sign out", "Revoke"): 36 high,
 * danger (red) or primary label. testID is the caller's.
 */
export function RowAction({
  label,
  onPress,
  tone = 'danger',
  disabled,
  loading,
  testID,
}: {
  label: string;
  onPress: () => void;
  tone?: 'danger' | 'primary' | undefined;
  disabled?: boolean | undefined;
  loading?: boolean | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const color = tone === 'danger' ? t.err : t.primary;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled || !!loading, busy: !!loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={{
        height: 36,
        minWidth: 44,
        paddingHorizontal: 10,
        borderRadius: 8,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.45 : 1,
      }}
    >
      {loading ? (
        <ActivityIndicator size="small" color={color} />
      ) : (
        <Text style={{ fontFamily: fonts.sans.medium, fontSize: 13.5, color }}>{label}</Text>
      )}
    </Pressable>
  );
}
