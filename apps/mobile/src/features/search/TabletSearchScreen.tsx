import { useEffect, useRef, useState } from 'react';
import { ScrollView, Text, View, type TextInput, useWindowDimensions } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NavigationProp } from '@react-navigation/native';
import { Chip, Segmented, SearchField, TYPE_NAME, useBottomClearance } from '@/components/kit';
import { text } from '@/theme/typography';
import { useTokens } from '@/theme/ThemeProvider';
import type { ContentType } from '@/api/schemas';
import type { RootStackParamList, SearchScope, TabletTabsParamList } from '@/navigation/types';
import { openSeriesFromRoot } from '@/navigation/openFromRoot';
import { useRecentSearches } from '@/state/recentSearchesStore';
import { LibraryScope } from './LibraryScope';
import { DiscoverScope } from './DiscoverScope';
import { discoverPlaceholder } from './placeholders';
import { SEARCH_DEBOUNCE_MS, useDebounced } from './useDebounced';
import { useSearchPicks } from './useSearchPicks';

const TYPES: readonly ContentType[] = ['manga', 'comic', 'novel', 'ebook', 'audio'];
const GUTTER = 32;
const MAX_WIDTH = 980;
const SCOPES = [
  { value: 'library', label: 'Library', testID: 'search-scope-library' },
  { value: 'discover', label: 'Discover', testID: 'search-scope-discover' },
] as const;

/**
 * The iPad Search tab (tkit `IPadSearch`): a page of the tablet shell, not a
 * modal. Title, the field with a Library | Discover scope switch, content-type
 * chips in Discover scope, then the same results as the phone search
 * (`LibraryScope`: recently opened, recent searches, series / collections /
 * groups; `DiscoverScope`: the metadata sources). The route params
 * (`scope`, `type`) let the Library "Add" actions and Discover open it in
 * Discover scope.
 * testIDs: `screen-search`, `search-input`, `search-scope-*`, `search-type-*`.
 */
export default function TabletSearchScreen() {
  const t = useTokens();
  const bottomClearance = useBottomClearance(64);
  const { width } = useWindowDimensions();
  const nav = useNavigation<NavigationProp<RootStackParamList>>();
  const route = useRoute<RouteProp<TabletTabsParamList, 'Search'>>();
  const [scope, setScope] = useState<SearchScope>(route.params?.scope ?? 'library');
  const [type, setTypeOnly] = useState<ContentType | 'all'>(route.params?.type ?? 'all');
  // Discover's source filter; a different content type drops it (a provider
  // only serves some types).
  const [provider, setProvider] = useState<string | undefined>(route.params?.provider);
  const setType = (next: ContentType | 'all') => {
    if (next !== type) setProvider(undefined);
    setTypeOnly(next);
  };
  // A collection's missing-book search: adds join it until cleared or re-targeted.
  const [collection, setCollection] = useState(route.params?.collection);
  const [q, setQ] = useState(route.params?.q ?? '');
  const [submitted, setSubmitted] = useState(route.params?.q?.trim() ?? '');
  const debounced = useDebounced(q, SEARCH_DEBOUNCE_MS);
  const input = useRef<TextInput>(null);
  const addRecent = useRecentSearches((s) => s.add);

  // A new request from elsewhere (Add series, Discover) re-targets the tab.
  const reqScope = route.params?.scope;
  const reqType = route.params?.type;
  const reqQ = route.params?.q;
  const reqProvider = route.params?.provider;
  const reqCollection = route.params?.collection;
  useEffect(() => {
    if (reqScope) setScope(reqScope);
    if (reqType) setTypeOnly(reqType);
    setProvider(reqProvider);
    // The tab outlives the request: a new one without a collection drops it.
    setCollection(reqCollection);
    if (reqQ != null) {
      setQ(reqQ);
      setSubmitted(reqQ.trim());
    }
  }, [reqScope, reqType, reqQ, reqProvider, reqCollection, route.params]);

  const changeQ = (next: string) => {
    setQ(next);
    if (!next.trim()) setSubmitted('');
  };
  const toDiscover = () => {
    const term = q.trim();
    if (term) addRecent(term);
    setScope('discover');
    setSubmitted(term);
  };
  const picks = useSearchPicks(toDiscover);
  const onSubmit = () => {
    const term = q.trim();
    if (!term) return;
    addRecent(term);
    if (scope === 'discover') setSubmitted(term);
  };

  const contentWidth = Math.min(width, MAX_WIDTH + GUTTER * 2) - GUTTER * 2;
  const columns = Math.max(3, Math.floor((contentWidth + 12) / (150 + 12)));

  return (
    <View testID="screen-search" style={{ flex: 1, backgroundColor: t.bg }}>
      <ScrollView
        testID="search-scroll"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: GUTTER,
          paddingTop: 8,
          paddingBottom: bottomClearance,
        }}
      >
        <View style={{ width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center' }}>
          <Text accessibilityRole="header" style={[text.largeTitle, { color: t.text }]}>
            Search
          </Text>
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 12,
              marginTop: 16,
            }}
          >
            <View style={{ flex: 1, minWidth: 280 }}>
              <SearchField
                ref={input}
                value={q}
                onChangeText={changeQ}
                onSubmit={onSubmit}
                placeholder={
                  scope === 'discover' ? discoverPlaceholder(type) : 'Search your library'
                }
                scope={scope}
                autoFocus={false}
              />
            </View>
            <View style={{ width: 230 }}>
              <Segmented
                size="sm"
                label="Search in"
                testID="search-scope"
                value={scope}
                onChange={(sc) => {
                  setScope(sc);
                  setSubmitted(sc === 'discover' ? q.trim() : '');
                }}
                options={SCOPES}
              />
            </View>
          </View>
          {scope === 'discover' ? (
            <ScrollView
              horizontal
              keyboardShouldPersistTaps="always"
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6, paddingTop: 14 }}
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
          {scope === 'library' ? (
            <LibraryScope q={q} debounced={debounced} setQ={changeQ} picks={picks} />
          ) : (
            <DiscoverScope
              q={q}
              submitted={submitted}
              type={type}
              contentWidth={contentWidth}
              columns={columns}
              onOpenSeries={(id) => openSeriesFromRoot(nav, id)}
              provider={provider}
              onClearProvider={() => setProvider(undefined)}
              collection={collection}
              onClearCollection={() => setCollection(undefined)}
              onSearchAllTypes={() => setType('all')}
            />
          )}
        </View>
      </ScrollView>
    </View>
  );
}
