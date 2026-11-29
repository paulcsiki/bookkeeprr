import { useEffect, useMemo } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Compass, Folder, Search } from 'lucide-react-native';
import { Button, EmptyState, Spinner } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { useContinueReading } from '@/api/hooks/useContinueReading';
import { useLibrarySearch } from '@/api/hooks/useLibrarySearch';
import { useRecentSearches } from '@/state/recentSearchesStore';
import type { ContentType } from '@/api/schemas';
import { HitRow, RecentTermRow, SectionTitle, WhenLabel, agoLabel } from './searchParts';

type ReaderType = 'manga' | 'comic' | 'light_novel' | 'ebook' | 'audiobook';
const READER_TO_TYPE: Record<ReaderType, ContentType> = {
  manga: 'manga',
  comic: 'comic',
  light_novel: 'novel',
  ebook: 'ebook',
  audiobook: 'audio',
};

export interface LibraryPicks {
  series: (id: number) => void;
  collection: (id: number) => void;
  group: (id: number) => void;
  /** Re-run the term as a provider search (iOS: scope switch; Android: same screen). */
  findInDiscover: () => void;
}

function ownedLabel(owned?: number | null, total?: number | null): string | null {
  if (owned == null) return null;
  return total ? `${owned}/${total} owned` : `${owned} owned`;
}

/**
 * Library scope of the global Search screen.
 * Empty field: "Recently opened" (Continue Reading, newest first) and "Recent
 * searches" (on-device, Clear). Typing: GET /api/library/search with series,
 * collections and groups; "Find in Discover" ends the list, or is the action of
 * the "Not in your library" state.
 */
export function LibraryScope({
  q,
  debounced,
  setQ,
  picks,
}: {
  q: string;
  debounced: string;
  setQ: (q: string) => void;
  picks: LibraryPicks;
}) {
  const t = useTokens();
  const term = debounced.trim();
  const recent = useRecentSearches();
  const hydrate = recent.hydrate;
  useEffect(() => {
    void hydrate();
  }, [hydrate]);
  const cr = useContinueReading();
  const search = useLibrarySearch(term);
  const now = Date.now();

  const recentlyOpened = useMemo(() => {
    const seen = new Set<number>();
    return (cr.data?.items ?? [])
      .filter((i) => (seen.has(i.seriesId) ? false : (seen.add(i.seriesId), true)))
      .slice(0, 6);
  }, [cr.data]);

  const pickSeries = (id: number) => {
    if (term) recent.add(term);
    picks.series(id);
  };

  if (!q.trim()) {
    return (
      <View testID="search-library-idle">
        {recentlyOpened.length > 0 ? (
          <>
            <SectionTitle>Recently opened</SectionTitle>
            {recentlyOpened.map((i) => {
              const pct = Math.round(Math.min(1, Math.max(0, i.position)) * 100);
              const vol = i.volumeNumber != null ? `Vol. ${i.volumeNumber}` : null;
              return (
                <HitRow
                  key={i.id}
                  testID={`search-recent-${i.seriesId}`}
                  title={i.title ?? 'Untitled'}
                  meta={[vol, i.finished ? 'Finished' : `${pct}%`].filter(Boolean).join(' · ')}
                  coverUrl={i.coverUrl}
                  type={READER_TO_TYPE[i.contentType as ReaderType]}
                  trailing={<WhenLabel>{agoLabel(i.updatedAt, now)}</WhenLabel>}
                  onPress={() => picks.series(i.seriesId)}
                />
              );
            })}
          </>
        ) : null}
        {recent.terms.length > 0 ? (
          <>
            <SectionTitle
              action={
                <Pressable
                  testID="search-recent-clear"
                  accessibilityRole="button"
                  onPress={recent.clear}
                  hitSlop={8}
                  style={{ minHeight: 36, justifyContent: 'center' }}
                >
                  <Text
                    style={{ fontFamily: fonts.sans.regular, fontSize: 13, color: t.textMuted }}
                  >
                    Clear
                  </Text>
                </Pressable>
              }
            >
              Recent searches
            </SectionTitle>
            {recent.terms.map((r) => (
              <RecentTermRow key={r} term={r} onPress={() => setQ(r)} />
            ))}
          </>
        ) : null}
        {recentlyOpened.length === 0 && recent.terms.length === 0 ? (
          <Text
            style={{
              marginTop: 18,
              fontFamily: fonts.sans.regular,
              fontSize: 14,
              color: t.textMuted,
            }}
          >
            Search titles, authors, collections and groups in your library.
          </Text>
        ) : null}
      </View>
    );
  }

  const data = search.data;
  if (!data) {
    if (search.isError) {
      return (
        <View style={{ marginTop: 24 }}>
          <EmptyState
            variant="err"
            icon={Search}
            title="Search didn't work"
            body="We couldn't reach the server. Check your connection and try again."
            actionLabel="Try again"
            onAction={() => void search.refetch()}
            testID="search-library-error"
          />
        </View>
      );
    }
    return (
      <View style={{ paddingTop: 32, alignItems: 'center' }}>
        <Spinner testID="search-library-loading" />
      </View>
    );
  }

  const total = data.series.length + data.collections.length + data.groups.length;
  if (total === 0) {
    return (
      <EmptyState
        layout="screen"
        variant="muted"
        icon={Search}
        title="Not in your library"
        body={`Nothing matches "${term}".`}
        actionLabel={`Find "${term}" in Discover`}
        actionTestID="search-find-discover"
        onAction={picks.findInDiscover}
        testID="search-library-empty"
      />
    );
  }

  return (
    <View testID="search-library-results">
      {data.series.length > 0 ? (
        <>
          <SectionTitle>{`In your library · ${data.series.length}`}</SectionTitle>
          {data.series.map((s) => (
            <HitRow
              key={s.id}
              testID={`search-hit-series-${s.id}`}
              title={s.title}
              q={term}
              meta={
                s.matchedField === 'altTitle' && s.matchedText
                  ? `Also known as ${s.matchedText}`
                  : [s.author, ownedLabel(s.owned, s.total)].filter(Boolean).join(' · ') || null
              }
              coverUrl={s.coverUrl}
              type={s.contentType}
              onPress={() => pickSeries(s.id)}
            />
          ))}
        </>
      ) : null}
      {data.collections.length > 0 ? (
        <>
          <SectionTitle>{`Collections · ${data.collections.length}`}</SectionTitle>
          {data.collections.map((c) => (
            <HitRow
              key={c.id}
              testID={`search-hit-collection-${c.id}`}
              title={c.name}
              q={term}
              meta={[
                c.author,
                c.memberCount != null
                  ? `${c.memberCount}${c.totalBooks ? `/${c.totalBooks}` : ''} books`
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')}
              coverUrl={c.coverUrl}
              type={c.contentType}
              onPress={() => {
                recent.add(term);
                picks.collection(c.id);
              }}
            />
          ))}
        </>
      ) : null}
      {data.groups.length > 0 ? (
        <>
          <SectionTitle>{`Groups · ${data.groups.length}`}</SectionTitle>
          {data.groups.map((g) => (
            <HitRow
              key={g.id}
              testID={`search-hit-group-${g.id}`}
              title={g.name}
              q={term}
              meta={`${g.seriesCount ?? 0} series${g.path && g.path !== g.name ? ` · ${g.path}` : ''}`}
              icon={
                <View
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 10,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: t.elevated2,
                  }}
                >
                  <Folder size={18} color={t.textMuted} />
                </View>
              }
              trailing={null}
              onPress={() => {
                recent.add(term);
                picks.group(g.id);
              }}
            />
          ))}
        </>
      ) : null}
      <View style={{ marginTop: 10 }}>
        <Button
          testID="search-find-discover"
          variant="secondary"
          icon={Compass}
          label={`Find "${term}" in Discover`}
          onPress={picks.findInDiscover}
        />
      </View>
    </View>
  );
}
