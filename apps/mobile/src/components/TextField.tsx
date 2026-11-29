// apps/mobile/src/components/TextField.tsx
import { useState, type Ref } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  type KeyboardTypeOptions,
  type ReturnKeyTypeOptions,
} from 'react-native';
import { Eye, EyeOff } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { text, fonts } from '@/theme/typography';
import { FieldBox } from './FieldBox';

interface Props {
  label: string;
  value: string;
  onChangeText: (next: string) => void;
  error?: string | undefined;
  /** Red border without a message line (the error is shown elsewhere). */
  invalid?: boolean | undefined;
  helper?: string | undefined;
  placeholder?: string | undefined;
  secureTextEntry?: boolean | undefined;
  keyboardType?: KeyboardTypeOptions | undefined;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters' | undefined;
  autoCorrect?: boolean | undefined;
  /** Most characters the field accepts. */
  maxLength?: number | undefined;
  /** iOS/Android autofill hint (e.g. 'password', 'email', 'new-password'). */
  autoComplete?:
    'email' | 'password' | 'new-password' | 'username' | 'one-time-code' | 'off' | undefined;
  testID?: string | undefined;
  /** Keyboard return key and its action (e.g. move to the next field). */
  returnKeyType?: ReturnKeyTypeOptions | undefined;
  onSubmitEditing?: (() => void) | undefined;
  /** Called when the field loses focus. */
  onBlur?: (() => void) | undefined;
  /** Ref to the underlying TextInput (to focus it from a previous field). */
  inputRef?: Ref<TextInput> | undefined;
  /** Mono 14px value (URLs, ids, paths, templates). */
  mono?: boolean | undefined;
  /** M3 outlined field with the label in the outline (Android tablet onboarding). */
  outlined?: boolean | undefined;
  /** Surface behind an outlined field, for the label's cut-out (default: page background). */
  labelBg?: string | undefined;
}

// Text input (mock `Field` + `Pw`): 14px label, 52px `sunken` field with an
// `input` border that turns primary on focus and red on error. A secure field
// gets a show / hide eye button (testID `${testID}-reveal`).
export function TextField({
  label,
  value,
  onChangeText,
  error,
  invalid,
  helper,
  placeholder,
  secureTextEntry,
  keyboardType,
  autoCapitalize = 'none',
  autoCorrect = false,
  maxLength,
  autoComplete,
  testID,
  returnKeyType,
  onSubmitEditing,
  onBlur,
  inputRef,
  mono,
  outlined,
  labelBg,
}: Props) {
  const t = useTokens();
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const input = (
    <>
      <TextInput
        disableFullscreenUI
        ref={inputRef}
        testID={testID}
        returnKeyType={returnKeyType}
        onSubmitEditing={onSubmitEditing}
        submitBehavior={onSubmitEditing ? 'submit' : undefined}
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          onBlur?.();
        }}
        placeholder={placeholder}
        placeholderTextColor={t.textMuted}
        secureTextEntry={secureTextEntry && !revealed}
        keyboardType={keyboardType}
        autoCapitalize={autoCapitalize}
        autoCorrect={autoCorrect}
        maxLength={maxLength}
        autoComplete={autoComplete}
        selectionColor={t.primary}
        style={{
          flex: 1,
          height: '100%',
          color: t.text,
          fontFamily: mono ? fonts.mono.regular : fonts.sans.regular,
          fontSize: mono ? 14 : 16,
        }}
      />
      {secureTextEntry ? (
        <Pressable
          testID={testID ? `${testID}-reveal` : undefined}
          accessibilityRole="button"
          accessibilityLabel={revealed ? 'Hide password' : 'Show password'}
          onPress={() => setRevealed((v) => !v)}
          style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
        >
          {revealed ? (
            <EyeOff size={18} color={t.textMuted} />
          ) : (
            <Eye size={18} color={t.textMuted} />
          )}
        </Pressable>
      ) : null}
    </>
  );
  const message = error ? (
    <Text
      testID={testID ? `${testID}-error` : undefined}
      style={[text.rowSub, { fontSize: 13, color: t.err }]}
    >
      {error}
    </Text>
  ) : helper ? (
    <Text style={[text.rowSub, { fontSize: 13, color: t.textMuted }]}>{helper}</Text>
  ) : null;

  if (outlined) {
    return (
      <View>
        <FieldBox
          outlined
          label={label}
          labelBg={labelBg}
          focused={focused}
          invalid={!!(error || invalid)}
          paddingRight={secureTextEntry ? 4 : 16}
        >
          {input}
        </FieldBox>
        {message ? <View style={{ marginTop: 4, paddingHorizontal: 16 }}>{message}</View> : null}
      </View>
    );
  }
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: t.text }}>{label}</Text>
      <FieldBox
        focused={focused}
        invalid={!!(error || invalid)}
        paddingRight={secureTextEntry ? 4 : 16}
      >
        {input}
      </FieldBox>
      {message}
    </View>
  );
}
