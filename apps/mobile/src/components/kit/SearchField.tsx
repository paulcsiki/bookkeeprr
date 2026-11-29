import { forwardRef, type ReactNode } from 'react';
import { Pressable, TextInput } from 'react-native';
import { ArrowLeft, Compass, Search, X } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { useKitPlatform } from './platform';
import { Glass } from './Glass';

/**
 * The search input used by the global search screen (mock `SearchOverlay`).
 * iOS: 52px glass pill docked at the bottom above the keyboard; the leading
 *   icon is a primary Compass in Discover scope, a muted Search in Library.
 * Android: 56px `elevated2` M3 search view at the top with a back arrow
 *   (`onBack`) and a clear X.
 * Screens never add their own page-level search field on iOS (one search
 * screen behind the tab-bar Search button); Android screens open search from
 * a `SearchBarButton`. testIDs: `search-input`, `search-clear`, `search-back`.
 */
export const SearchField = forwardRef<
  TextInput,
  {
    value: string;
    onChangeText: (q: string) => void;
    onSubmit?: (() => void) | undefined;
    placeholder: string;
    scope?: 'library' | 'discover' | undefined;
    onBack?: (() => void) | undefined;
    autoFocus?: boolean | undefined;
    trailing?: ReactNode | undefined;
  }
>(function SearchField(
  {
    value,
    onChangeText,
    onSubmit,
    placeholder,
    scope = 'library',
    onBack,
    autoFocus = true,
    trailing,
  },
  ref,
) {
  const t = useTokens();
  const android = useKitPlatform() === 'android';
  const Lead = scope === 'discover' ? Compass : Search;
  return (
    <Glass
      testID="search-field"
      radius={android ? 28 : 26}
      solid={t.elevated2}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        height: android ? 56 : 52,
        paddingLeft: android ? 4 : 16,
        paddingRight: android ? 4 : 8,
      }}
    >
      {android ? (
        <Pressable
          testID="search-back"
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={onBack}
          style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
        >
          <ArrowLeft size={22} color={t.text} />
        </Pressable>
      ) : (
        <Lead size={18} color={scope === 'discover' ? t.primary : t.textMuted} />
      )}
      <TextInput
        disableFullscreenUI
        ref={ref}
        testID="search-input"
        accessibilityLabel={placeholder}
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmit}
        placeholder={placeholder}
        placeholderTextColor={t.textMuted}
        returnKeyType="search"
        autoFocus={autoFocus}
        autoCapitalize="none"
        autoCorrect={false}
        selectionColor={t.primary}
        style={{
          flex: 1,
          height: '100%',
          fontFamily: fonts.sans.regular,
          fontSize: android ? 16 : 17,
          color: t.text,
        }}
      />
      {value ? (
        <Pressable
          testID="search-clear"
          accessibilityRole="button"
          accessibilityLabel="Clear"
          onPress={() => onChangeText('')}
          style={{
            width: android ? 44 : 28,
            height: android ? 44 : 28,
            borderRadius: 22,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: android ? undefined : t.elevated2,
          }}
        >
          <X size={android ? 20 : 14} color={t.textMuted} />
        </Pressable>
      ) : (
        trailing
      )}
    </Glass>
  );
});
