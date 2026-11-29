import { Pressable, TextInput, View } from 'react-native';
import { Search, X } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';

/**
 * A page-level filter box (design audit and logs search): a 44px `sunken`
 * field with a search icon and a clear cross. Not the global search; it only
 * narrows the list already on the page. testIDs: `${testID}` (input) and
 * `${testID}-clear`.
 */
export function FilterInput({
  value,
  onChangeText,
  placeholder,
  testID,
}: {
  value: string;
  onChangeText: (v: string) => void;
  placeholder: string;
  testID: string;
}) {
  const t = useTokens();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        height: 44,
        paddingHorizontal: 12,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: t.input,
        backgroundColor: t.sunken,
      }}
    >
      <Search size={16} color={t.textMuted} />
      <TextInput
        disableFullscreenUI
        testID={testID}
        accessibilityLabel={placeholder}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={t.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        selectionColor={t.primary}
        style={{
          flex: 1,
          minWidth: 0,
          color: t.text,
          fontFamily: fonts.sans.regular,
          fontSize: 16,
        }}
      />
      {value !== '' ? (
        <Pressable
          testID={`${testID}-clear`}
          accessibilityRole="button"
          accessibilityLabel="Clear"
          hitSlop={8}
          onPress={() => onChangeText('')}
        >
          <X size={16} color={t.textMuted} />
        </Pressable>
      ) : null}
    </View>
  );
}
