import { useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
  type TextInput,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { X } from 'lucide-react-native';
import { OwnWindowInsets, useNativeModalSidePadding } from '@/components/SideInsets';
import { Chip, Glass, SearchField, TYPE_NAME, useKitPlatform } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import type { ContentType } from '@/api/schemas';
import type { RootStackParamList, SearchScope } from '@/navigation/types';
import {
  openBookSeriesFromRoot,
  openGroupFromRoot,
  openSeriesFromRoot,
} from '@/navigation/openFromRoot';
import { useRecentSearches } from '@/state/recentSearchesStore';
import { LibraryScope, type LibraryPicks } from './LibraryScope';
import { DiscoverScope } from './DiscoverScope';
import { discoverPlaceholder } from './placeholders';
import { SEARCH_DEBOUNCE_MS as DEBOUNCE_MS, useDebounced } from './useDebounced';

export { discoverPlaceholder };

const TYPES: readonly ContentType[] = ['manga', 'comic', 'novel', 'ebook', 'audio'];
function useKeyboardUp(): boolean {
  const [up, setUp] = useState(false);
  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const a = Keyboard.addListener(showEvt, () => setUp(true));
    const b = Keyboard.addListener(hideEvt, () => setUp(false));
    return () => {
      a.remove();
      b.remove();
    };
  }, []);
  return up;
}

/**
 * Global search (root stack route `Search`).
 * iOS: one search screen behind the tab-bar Search button. Results scroll over
 *   a blurred backdrop; docked at the bottom above the keyboard are the
 *   content-type chips (Discover scope), a glass Library | Discover scope
 *   switch and the glass field with a round close button. The starting scope
 *   follows the tab it was opened from.
 * Android: the M3 search view, opened from a screen's top search bar: the
 *   field sits at the top with a back arrow (type chips under it in Discover
 *   scope), results below, no scope switch ("Find in Discover" switches the
 *   screen to provider search).
 * testIDs: `screen-search`, `search-input`, `search-close` / `search-back`,
 *   `search-scope-library` / `search-scope-discover`, `search-type-<type>`.
 */
export default function SearchScreen() {
  // A native iOS modal: measure its own insets (see OwnWindowInsets).
  return (
    <OwnWindowInsets>
      <SearchScreenBody />
    </OwnWindowInsets>
  );
}

function SearchScreenBody() {
  const t = useTokens();
  const insets = useSafeAreaInsets();
  // iOS presents Search as a native modal outside the app's side padding.
  const sidePad = useNativeModalSidePadding();
  const ios = useKitPlatform() === 'ios';
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<RootStackParamList, 'Search'>>();
  const [scope, setScope] = useState<SearchScope>(route.params?.scope ?? 'library');
  const [type, setTypeOnly] = useState<ContentType | 'all'>(route.params?.type ?? 'all');
  // Discover's source filter; a different content type drops it (a provider
  // only serves some types).
  const [provider, setProvider] = useState<string | undefined>(route.params?.provider);
  const setType = (next: ContentType | 'all') => {
    if (next !== type) setProvider(undefined);
    setTypeOnly(next);
  };
  // A pre-filled query (e.g. a collection's missing book) searches right away.
  // A collection's missing-book search: adds join it until cleared.
  const [collection, setCollection] = useState(route.params?.collection);
  const [q, setQ] = useState(route.params?.q ?? '');
  const [submitted, setSubmitted] = useState(route.params?.q?.trim() ?? '');
  const debounced = useDebounced(q, DEBOUNCE_MS);
  const keyboardUp = useKeyboardUp();
  const input = useRef<TextInput>(null);
  const addRecent = useRecentSearches((s) => s.add);

  const close = () => {
    Keyboard.dismiss();
    nav.goBack();
  };
  // Leave search, then navigate inside the tab shell.
  const leave = (go: () => void) => {
    Keyboard.dismiss();
    nav.goBack();
    go();
  };

  const toDiscover = () => {
    const term = q.trim();
    if (term) addRecent(term);
    setScope('discover');
    setSubmitted(term);
  };

  const picks: LibraryPicks = {
    series: (id) => leave(() => openSeriesFromRoot(nav, id)),
    collection: (id) => leave(() => openBookSeriesFromRoot(nav, id)),
    group: (id) => leave(() => openGroupFromRoot(nav, id)),
    findInDiscover: toDiscover,
  };

  const onSubmit = () => {
    const term = q.trim();
    if (!term) return;
    addRecent(term);
    if (scope === 'discover') setSubmitted(term);
  };

  const changeQ = (next: string) => {
    setQ(next);
    if (!next.trim()) setSubmitted('');
  };

  const placeholder = scope === 'discover' ? discoverPlaceholder(type) : 'Search your library';

  const body =
    scope === 'library' ? (
      <LibraryScope q={q} debounced={debounced} setQ={changeQ} picks={picks} />
    ) : (
      <DiscoverScope
        q={q}
        submitted={submitted}
        type={type}
        onOpenSeries={(id) => leave(() => openSeriesFromRoot(nav, id))}
        provider={provider}
        onClearProvider={() => setProvider(undefined)}
        collection={collection}
        onClearCollection={() => setCollection(undefined)}
        onSearchAllTypes={() => setType('all')}
      />
    );

  if (!ios) {
    return (
      <View testID="screen-search" style={{ flex: 1, backgroundColor: t.bg }}>
        <View
          style={{
            paddingTop: insets.top + 8,
            paddingHorizontal: 8,
            paddingBottom: 8,
            borderBottomWidth: 1,
            borderBottomColor: t.border,
          }}
        >
          <SearchField
            ref={input}
            value={q}
            onChangeText={changeQ}
            onSubmit={onSubmit}
            placeholder={placeholder}
            scope={scope}
            onBack={close}
          />
          {scope === 'discover' ? (
            <ScrollView
              horizontal
              keyboardShouldPersistTaps="always"
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6, paddingHorizontal: 8, paddingTop: 12 }}
            >
              {(['all', ...TYPES] as const).map((k) => (
                <Chip
                  key={k}
                  testID={`search-type-${k}`}
                  active={type === k}
                  onPress={() => setType(k)}
                >
                  {k === 'all' ? 'All types' : TYPE_NAME[k]}
                </Chip>
              ))}
            </ScrollView>
          ) : null}
        </View>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingBottom: insets.bottom + 32,
          }}
        >
          {body}
        </ScrollView>
      </View>
    );
  }

  return (
    <View testID="screen-search" style={{ flex: 1 }}>
      <Glass
        tint={t.glassBackdrop}
        bordered={false}
        shadow={false}
        pointerEvents="none"
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
      />
      <KeyboardAvoidingView behavior="padding" style={[{ flex: 1 }, sidePad]}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: 16 }}
        >
          {body}
        </ScrollView>
        <View
          style={{
            gap: 8,
            paddingHorizontal: 12,
            paddingTop: 8,
            paddingBottom: keyboardUp ? 10 : Math.max(insets.bottom, 10),
          }}
        >
          {scope === 'discover' ? (
            <ScrollView
              horizontal
              keyboardShouldPersistTaps="always"
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6, paddingHorizontal: 4 }}
            >
              {(['all', ...TYPES] as const).map((k) => (
                <TypeChip
                  key={k}
                  label={k === 'all' ? 'All types' : TYPE_NAME[k]}
                  on={type === k}
                  onPress={() => setType(k)}
                  testID={`search-type-${k}`}
                />
              ))}
            </ScrollView>
          ) : null}
          <ScopeSwitch
            scope={scope}
            onChange={(sc) => {
              setScope(sc);
              setSubmitted(sc === 'discover' ? q.trim() : '');
            }}
          />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <SearchField
                ref={input}
                value={q}
                onChangeText={changeQ}
                onSubmit={onSubmit}
                placeholder={placeholder}
                scope={scope}
              />
            </View>
            <Pressable
              testID="search-close"
              accessibilityRole="button"
              accessibilityLabel="Close search"
              onPress={close}
            >
              <Glass
                radius={26}
                style={{ width: 52, height: 52, alignItems: 'center', justifyContent: 'center' }}
              >
                <X size={20} color={t.text} />
              </Glass>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

/** iOS Library | Discover scope switch: a 230px glass capsule, solid primary selection. */
function ScopeSwitch({
  scope,
  onChange,
}: {
  scope: SearchScope;
  onChange: (s: SearchScope) => void;
}) {
  const t = useTokens();
  return (
    <Glass
      radius={999}
      shadow={false}
      style={{ alignSelf: 'center', width: 230, flexDirection: 'row', padding: 3 }}
    >
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel="Search in"
        style={{ flex: 1, flexDirection: 'row' }}
      >
        {(['library', 'discover'] as const).map((sc) => {
          const on = scope === sc;
          return (
            <Pressable
              key={sc}
              testID={`search-scope-${sc}`}
              accessibilityRole="radio"
              accessibilityState={{ checked: on, selected: on }}
              accessibilityLabel={sc === 'library' ? 'Library' : 'Discover'}
              onPress={() => onChange(sc)}
              style={{
                flex: 1,
                height: 32,
                borderRadius: 16,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: on ? t.primary : undefined,
              }}
            >
              <Text
                style={{
                  fontFamily: fonts.sans.semibold,
                  fontSize: 13.5,
                  color: on ? t.primaryFg : t.text,
                  opacity: on ? 1 : 0.75,
                }}
              >
                {sc === 'library' ? 'Library' : 'Discover'}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </Glass>
  );
}

/** Content-type filter chip in the docked bar: solid primary when on, glass when off. */
function TypeChip({
  label,
  on,
  onPress,
  testID,
}: {
  label: string;
  on: boolean;
  onPress: () => void;
  testID: string;
}) {
  const t = useTokens();
  const content = (
    <Text
      style={{
        fontFamily: fonts.sans.medium,
        fontSize: 13,
        color: on ? t.primaryFg : t.text,
      }}
    >
      {label}
    </Text>
  );
  const box = {
    height: 32,
    paddingHorizontal: 12,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  };
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      onPress={onPress}
    >
      {on ? (
        <View style={{ ...box, borderRadius: 16, backgroundColor: t.primary }}>{content}</View>
      ) : (
        <Glass radius={16} shadow={false} style={box}>
          {content}
        </Glass>
      )}
    </Pressable>
  );
}
