import { useRef, useState, type ReactNode } from 'react';
import { Keyboard, Pressable, ScrollView, TextInput, View } from 'react-native';
import { ArrowLeft, Search, X } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { LibraryScope } from './LibraryScope';
import { SEARCH_DEBOUNCE_MS, useDebounced } from './useDebounced';
import { useSearchPicks } from './useSearchPicks';

/** Max width of the bar and the dropdown (the design: 720). */
export const DOCKED_SEARCH_MAX_WIDTH = 720;

/**
 * M3 docked search bar for large Android screens (tkit `DockedSearch`): the bar
 * itself becomes the input and the results drop down beneath it - no full-
 * screen search view. 56dp `elevated2` pill with a leading search icon and a
 * trailing slot; focused: a back arrow, a clear X while typing, and the
 * dropdown (`LibraryScope`: recently opened and recent searches while the field
 * is empty, then series, collections and groups). A pick navigates into the
 * Library and closes the dropdown. "Find in Discover" reports the term through
 * `onFindInDiscover`.
 *
 * `scope="discover"`: the page shows the results itself (Discover shelves and
 * the metadata sources), so there is no dropdown; the bar reports the term via
 * `onChangeText` / `onSubmit`.
 * testIDs: `docked-search`, `docked-search-input`, `docked-search-back`,
 * `docked-search-clear`, `docked-search-results`.
 */
export function DockedSearch({
  scope = 'library',
  placeholder,
  trailing,
  defaultQuery = '',
  searching,
  onBack,
  onFindInDiscover,
  onChangeText,
  onSubmit,
}: {
  scope?: 'library' | 'discover' | undefined;
  placeholder?: string | undefined;
  trailing?: ReactNode | undefined;
  /** Initial text (a term handed over from another page). */
  defaultQuery?: string | undefined;
  /** Discover scope: the page is showing results, so the leading icon is a back arrow calling `onBack`. */
  searching?: boolean | undefined;
  onBack?: (() => void) | undefined;
  onFindInDiscover?: ((term: string) => void) | undefined;
  onChangeText?: ((q: string) => void) | undefined;
  onSubmit?: ((q: string) => void) | undefined;
}) {
  const t = useTokens();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState(defaultQuery);
  const debounced = useDebounced(q, SEARCH_DEBOUNCE_MS);
  const input = useRef<TextInput>(null);
  const dropdown = scope === 'library';

  const close = () => {
    setOpen(false);
    changeQ('');
    input.current?.blur();
    Keyboard.dismiss();
  };
  const changeQ = (next: string) => {
    setQ(next);
    onChangeText?.(next);
  };
  const picks = useSearchPicks(() => {
    const term = q.trim();
    close();
    onFindInDiscover?.(term);
  }, close);

  const showResults = open && dropdown;
  return (
    <View
      testID="docked-search"
      style={{ width: '100%', maxWidth: DOCKED_SEARCH_MAX_WIDTH, zIndex: 30 }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
          height: 56,
          paddingLeft: 8,
          paddingRight: 6,
          backgroundColor: t.elevated2,
          borderRadius: 28,
          ...(showResults ? { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 } : null),
        }}
      >
        {(open && dropdown) || searching ? (
          <Pressable
            testID="docked-search-back"
            accessibilityRole="button"
            accessibilityLabel={searching ? 'Back to Discover' : 'Back'}
            onPress={searching && onBack ? onBack : close}
            style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
          >
            <ArrowLeft size={22} color={t.text} />
          </Pressable>
        ) : (
          <View style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Search size={20} color={t.text} />
          </View>
        )}
        <TextInput
          disableFullscreenUI
          ref={input}
          testID="docked-search-input"
          accessibilityLabel={placeholder ?? 'Search your library'}
          value={q}
          onChangeText={changeQ}
          onFocus={() => setOpen(true)}
          onSubmitEditing={() => onSubmit?.(q.trim())}
          placeholder={placeholder ?? 'Search your library'}
          placeholderTextColor={t.textMuted}
          returnKeyType="search"
          autoCorrect={false}
          style={{
            flex: 1,
            height: '100%',
            padding: 0,
            fontFamily: fonts.sans.regular,
            fontSize: 16,
            color: t.text,
          }}
        />
        {open && q ? (
          <Pressable
            testID="docked-search-clear"
            accessibilityRole="button"
            accessibilityLabel="Clear"
            onPress={() => changeQ('')}
            style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
          >
            <X size={20} color={t.textMuted} />
          </Pressable>
        ) : (
          trailing
        )}
      </View>
      {showResults ? (
        <View
          testID="docked-search-results"
          style={{
            position: 'absolute',
            top: 56,
            left: 0,
            right: 0,
            maxHeight: 420,
            borderBottomLeftRadius: 28,
            borderBottomRightRadius: 28,
            borderTopWidth: 1,
            borderTopColor: t.border,
            backgroundColor: t.elevated2,
            elevation: 12,
            overflow: 'hidden',
          }}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 16 }}
          >
            <LibraryScope q={q} debounced={debounced} setQ={changeQ} picks={picks} />
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
}
