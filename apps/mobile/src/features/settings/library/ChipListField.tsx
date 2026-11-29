import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { X } from 'lucide-react-native';
import { Field } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';

/**
 * A list of short mono values as removable chips with an add field in a
 * sunken box (the mock's "Blocked categories"). Enter, "done" or a comma adds
 * the typed value. testIDs: `${testID}-input`, `${testID}-chip-${value}`,
 * `${testID}-remove-${value}`.
 */
export function ChipListField({
  label,
  hint,
  value,
  onChange,
  placeholder,
  disabled,
  testID,
}: {
  label: string;
  hint?: string | undefined;
  value: readonly string[];
  onChange: (next: string[]) => void;
  placeholder: string;
  disabled?: boolean | undefined;
  testID: string;
}) {
  const t = useTokens();
  const [draft, setDraft] = useState('');
  const add = (raw: string) => {
    const v = raw.trim().replace(/,$/, '').trim();
    if (v !== '' && !value.includes(v)) onChange([...value, v]);
    setDraft('');
  };
  return (
    <Field label={label} hint={hint}>
      <View
        testID={testID}
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 6,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: t.input,
          backgroundColor: t.sunken,
          padding: 8,
          opacity: disabled ? 0.5 : 1,
        }}
      >
        {value.map((v) => (
          <View
            key={v}
            testID={`${testID}-chip-${v}`}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              height: 32,
              paddingLeft: 10,
              paddingRight: 4,
              gap: 4,
              borderRadius: 999,
              backgroundColor: t.elevated2,
            }}
          >
            <Text style={{ fontFamily: fonts.mono.regular, fontSize: 12.5, color: t.text }}>
              {v}
            </Text>
            <Pressable
              testID={`${testID}-remove-${v}`}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${v}`}
              disabled={disabled}
              onPress={() => onChange(value.filter((x) => x !== v))}
              style={{ width: 24, height: 24, alignItems: 'center', justifyContent: 'center' }}
            >
              <X size={12} color={t.textMuted} />
            </Pressable>
          </View>
        ))}
        <TextInput
          disableFullscreenUI
          testID={`${testID}-input`}
          accessibilityLabel={label}
          editable={!disabled}
          value={draft}
          onChangeText={(v) => (v.endsWith(',') ? add(v) : setDraft(v))}
          onSubmitEditing={() => add(draft)}
          onBlur={() => add(draft)}
          returnKeyType="done"
          autoCapitalize="none"
          autoCorrect={false}
          placeholder={placeholder}
          placeholderTextColor={t.textMuted}
          style={{
            flex: 1,
            minWidth: 110,
            height: 32,
            paddingHorizontal: 4,
            paddingVertical: 0,
            fontFamily: fonts.mono.regular,
            fontSize: 13,
            color: t.text,
          }}
        />
      </View>
    </Field>
  );
}
