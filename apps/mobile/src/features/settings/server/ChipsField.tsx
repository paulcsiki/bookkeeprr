import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { X } from 'lucide-react-native';
import { Field } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';

/**
 * A list of short strings as removable chips (design `Chips`: scopes, groups,
 * trusted proxies): the chips sit in a `sunken` box with an add input. A comma,
 * Done or leaving the field adds what was typed (several at once when comma
 * separated, duplicates ignored); the cross on a chip removes it; Backspace on
 * an empty input removes the last. testIDs: `${testID}-input`, and
 * `${testID}-chip-${value}` on each chip's remove button.
 */
export function ChipsField({
  label,
  value,
  onChange,
  placeholder,
  hint,
  mono = true,
  testID,
}: {
  label: string;
  value: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
  hint?: string | undefined;
  mono?: boolean | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  const [draft, setDraft] = useState('');
  const [focused, setFocused] = useState(false);
  const family = mono ? fonts.mono.regular : fonts.sans.regular;

  function commit(raw: string) {
    const parts = raw
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    const fresh = parts.filter((p, i) => !value.includes(p) && parts.indexOf(p) === i);
    if (fresh.length > 0) onChange([...value, ...fresh]);
    setDraft('');
  }

  return (
    <Field label={label} hint={hint}>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 6,
          padding: 8,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: focused ? t.primary : t.input,
          backgroundColor: t.sunken,
        }}
      >
        {value.map((c) => (
          <View
            key={c}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              height: 32,
              paddingLeft: 10,
              paddingRight: 2,
              borderRadius: 999,
              backgroundColor: t.elevated2,
            }}
          >
            <Text style={{ fontFamily: family, fontSize: 12.5, color: t.text }}>{c}</Text>
            <Pressable
              testID={testID ? `${testID}-chip-${c}` : undefined}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${c}`}
              hitSlop={6}
              onPress={() => onChange(value.filter((x) => x !== c))}
              style={{ width: 28, height: 28, alignItems: 'center', justifyContent: 'center' }}
            >
              <X size={12} color={t.textMuted} />
            </Pressable>
          </View>
        ))}
        <TextInput
          disableFullscreenUI
          testID={testID ? `${testID}-input` : undefined}
          accessibilityLabel={label}
          value={draft}
          onChangeText={(next) => {
            if (next.endsWith(',')) commit(next);
            else setDraft(next);
          }}
          onSubmitEditing={(e) => commit(e.nativeEvent.text)}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            if (draft.trim() !== '') commit(draft);
          }}
          onKeyPress={(e) => {
            const last = value[value.length - 1];
            if (e.nativeEvent.key === 'Backspace' && draft === '' && last !== undefined) {
              onChange(value.slice(0, -1));
            }
          }}
          returnKeyType="done"
          submitBehavior="submit"
          autoCapitalize="none"
          autoCorrect={false}
          placeholder={placeholder}
          placeholderTextColor={t.textMuted}
          selectionColor={t.primary}
          style={{
            flexGrow: 1,
            minWidth: 120,
            height: 32,
            paddingHorizontal: 4,
            fontFamily: fonts.mono.regular,
            fontSize: 13,
            color: t.text,
          }}
        />
      </View>
    </Field>
  );
}
