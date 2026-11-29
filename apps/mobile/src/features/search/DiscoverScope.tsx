import { useMemo, useState } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import { AlertTriangle, Search, SearchX } from 'lucide-react-native';
import { Banner, Button, EmptyState, Eyebrow, TYPE_NAME } from '@/components/kit';
import { useWindowSideInsets } from '@/components/SideInsets';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import type { ContentType } from '@/api/schemas';
import type { SearchCollection } from '@/navigation/types';
import type { AddChoice } from '@/features/discover/useDiscoverAdd';
import { ApiError } from '@/api/client';
import { useDiscoverSearch, type DiscoverResultItem } from '@/api/hooks/useDiscoverSearch';
import { useDiscoverSources } from '@/api/hooks/useDiscoverSources';
import { useOnlineGate } from '@/features/system/online';
import { DiscoverDetailSheet } from '@/screens/discover/DiscoverDetailSheet';
import { HitCard } from '@/features/discover/HitCard';
import { Riffle } from '@/features/discover/Riffle';
import {
  providerErrorSummary,
  phoneShelfColumns,
  providerName,
  readySourcesFor,
  sourceRows,
} from '@/features/discover/model';
import { useDiscoverAdd } from '@/features/discover/useDiscoverAdd';
import { useSuwayomiSource } from '@/features/discover/filterStore';
import { liveSource, noPreferredSources, sourceLabel } from '@/features/discover/suwayomi/model';

/** Why a Discover search failed, in plain words: only a transport failure is "couldn't reach". */
export function searchErrorBody(err: unknown): string {
  if (err instanceof ApiError && err.status !== 0) {
    if (err.status === 403) return "You don't have permission to search here.";
    return "The server couldn't run this search. Try again in a moment.";
  }
  return "We couldn't reach the server. Check your connection and try again.";
}

export { providerErrorSummary, providerName };

/** A quick add's choice: join the collection only when the result is its kind of book. */
export function joinChoice(
  r: { contentType: ContentType },
  collection: SearchCollection | undefined,
): AddChoice {
  return collection && r.contentType === collection.contentType
    ? { options: { bookSeriesId: collection.id } }
    : {};
}

const GAP = 12;
/** Horizontal padding of the Search screen's scroll content. */
const PAGE_PAD = 16;

/**
 * Discover scope of the global Search screen (MagicPath "Mobile - Discover"
 * `DiscoverResults`): asks the metadata providers on submit
 * (GET /api/discover/search, `contentType` from the type chips or the Discover
 * screen). Idle: which sources it asks. Searching: the riffle. Results:
 * per-provider chips (count, or failed), the provider-errors banner, the
 * result count and time, then a 3-column grid of result cards that quick-add
 * or open the detail sheet. Failed providers never hide the others' results.
 */
export function DiscoverScope(props: Parameters<typeof DiscoverScopeBody>[0]) {
  const t = useTokens();
  const { provider, onClearProvider, type, collection, onClearCollection } = props;
  const sources = useDiscoverSources();
  const savedSource = useSuwayomiSource(type);
  const filtered = !!provider && provider !== 'all';
  // The join note shows only while the type filter can hold the collection's
  // kind of book; the join itself is still checked per result (joinChoice).
  const joinNote = !!collection && (type === 'all' || type === collection.contentType);
  if (!filtered && !joinNote) return <DiscoverScopeBody {...props} />;
  const sw = sources.data?.suwayomi?.sources;
  const name = !filtered
    ? ''
    : provider === 'suwayomi'
      ? `Suwayomi · ${sourceLabel(sw, liveSource(sw, savedSource))}`
      : providerName(provider);
  const rowStyle = {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 4,
    paddingTop: 12,
  };
  const noteStyle = {
    flexShrink: 1,
    fontFamily: fonts.sans.regular,
    fontSize: 13,
    color: t.textMuted,
  };
  return (
    <View>
      {filtered ? (
        <View testID="search-discover-provider" style={rowStyle}>
          <Text style={noteStyle}>
            Asking <Text style={{ fontFamily: fonts.sans.medium, color: t.text }}>{name}</Text> only
          </Text>
          {onClearProvider ? (
            <Pressable
              testID="search-discover-provider-clear"
              accessibilityRole="button"
              onPress={onClearProvider}
              style={{ marginLeft: 'auto', minHeight: 32, justifyContent: 'center' }}
            >
              <Text style={{ fontFamily: fonts.sans.medium, fontSize: 13, color: t.primary }}>
                All sources
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {collection && joinNote ? (
        <View testID="search-discover-collection" style={rowStyle}>
          <Text style={noteStyle}>
            {collection.contentType === 'audio' ? 'Audiobooks' : 'Books'} you add join{' '}
            <Text style={{ fontFamily: fonts.sans.medium, color: t.text }}>{collection.name}</Text>
          </Text>
          {onClearCollection ? (
            <Pressable
              testID="search-discover-collection-clear"
              accessibilityRole="button"
              onPress={onClearCollection}
              style={{ marginLeft: 'auto', minHeight: 32, justifyContent: 'center' }}
            >
              <Text style={{ fontFamily: fonts.sans.medium, fontSize: 13, color: t.primary }}>
                Don’t add to it
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <DiscoverScopeBody {...props} />
    </View>
  );
}

function DiscoverScopeBody({
  q,
  submitted,
  type,
  provider,
  collection,
  onOpenSeries,
  onSearchAllTypes,
  contentWidth,
  columns: columnsProp,
}: {
  q: string;
  submitted: string;
  type: ContentType | 'all';
  /** Discover's source filter: ask only this provider. */
  provider?: string | undefined;
  onClearProvider?: (() => void) | undefined;
  /** Books added here join this collection (its missing-book search). */
  collection?: SearchCollection | undefined;
  onClearCollection?: (() => void) | undefined;
  onOpenSeries: (seriesId: number) => void;
  onSearchAllTypes?: (() => void) | undefined;
  /** Width of the area the grid lays out in (default: the window minus the page padding). */
  contentWidth?: number | undefined;
  /** Grid columns (default 3; tablets pass more). */
  columns?: number | undefined;
}) {
  const t = useTokens();
  const { width, height } = useWindowDimensions();
  const side = useWindowSideInsets();
  const { gate, online } = useOnlineGate();
  const sources = useDiscoverSources();
  const suwayomi = provider === 'suwayomi';
  const swSources = sources.data?.suwayomi?.sources;
  const sourceId = liveSource(swSources, useSuwayomiSource(type));
  // "All preferred sources" with none preferred has nothing to ask.
  const noPreferred =
    suwayomi && sourceId === null && swSources !== undefined && noPreferredSources(swSources);
  const search = useDiscoverSearch({
    query: submitted,
    contentType: type,
    ...(provider && provider !== 'all' ? { provider } : {}),
    ...(suwayomi ? { sourceId } : {}),
    ...(noPreferred ? { enabled: false } : {}),
  });
  const { add, stateOf } = useDiscoverAdd();
  const [detail, setDetail] = useState<DiscoverResultItem | null>(null);
  // Phones: 3 columns in portrait, as many as fit once turned to landscape.
  const gridWidth = contentWidth ?? width - side.left - side.right - PAGE_PAD * 2;
  const columns = columnsProp ?? phoneShelfColumns(width, height, gridWidth, GAP);
  const cardW = Math.floor((gridWidth - GAP * (columns - 1)) / columns);

  const errors = search.data?.providerErrors;
  const rows = useMemo(
    () => sourceRows(sources.data?.sources, errors ?? []),
    [sources.data, errors],
  );
  const asking =
    provider && provider !== 'all'
      ? [suwayomi ? sourceLabel(swSources, sourceId) : providerName(provider)]
      : readySourcesFor(sourceRows(sources.data?.sources, []), type).map((r) => r.name);

  const sheet = (
    <DiscoverDetailSheet
      result={detail}
      type={type}
      onClose={() => setDetail(null)}
      onOpenSeries={onOpenSeries}
      bookSeriesId={collection?.id}
      joinType={collection?.contentType}
    />
  );

  if (noPreferred) {
    return (
      <View testID="search-discover-suwayomi-preferred" style={{ marginTop: 24 }}>
        <EmptyState
          variant="muted"
          icon={Search}
          title="Set preferred sources in Suwayomi settings"
          body="Searching all preferred sources needs at least one. Or pick one source in Discover."
        />
      </View>
    );
  }

  if (!submitted) {
    return (
      <View testID="search-discover-idle" style={{ paddingTop: 18 }}>
        <Eyebrow>
          {asking.length > 0 ? `Asks ${asking.length} sources` : 'Search your sources'}
        </Eyebrow>
        <Text
          style={{
            marginTop: 6,
            fontFamily: fonts.sans.regular,
            fontSize: 13.5,
            color: t.textMuted,
          }}
        >
          {asking.length > 0
            ? asking.join(', ')
            : `Find new ${type === 'all' ? 'manga, comics, books and audiobooks' : TYPE_NAME[type].toLowerCase()} to add.`}
        </Text>
        {q.trim() ? (
          <Text
            style={{
              marginTop: 16,
              fontFamily: fonts.sans.regular,
              fontSize: 13.5,
              color: t.textMuted,
            }}
          >
            {`Press search to look for "${q.trim()}".`}
          </Text>
        ) : null}
      </View>
    );
  }

  if (!online && !search.data) {
    return (
      <View style={{ marginTop: 24 }}>
        <EmptyState
          variant="muted"
          icon={SearchX}
          title="You're offline"
          body="Reconnect to search your sources."
        />
      </View>
    );
  }

  if (search.isLoading) {
    return (
      <Riffle
        testID="search-discover-loading"
        label={`Searching for "${submitted}"`}
        sub={asking.length > 0 ? `Asking ${asking[0]} · ${asking.length} sources` : undefined}
      />
    );
  }

  if (search.isError || !search.data) {
    return (
      <View style={{ marginTop: 24 }}>
        <EmptyState
          variant="err"
          icon={SearchX}
          title="Search didn't work"
          body={searchErrorBody(search.error)}
          actionLabel="Try again"
          onAction={() => void search.refetch()}
          testID="search-discover-error"
        />
      </View>
    );
  }

  const { results, providerErrors, tookMs } = search.data;
  // Provider chips: every ready source for the type, plus any that answered
  // or failed.
  const chipIds = [
    ...new Set([
      ...readySourcesFor(rows, type).map((r) => r.id),
      ...results.map((r) => r.source),
      ...providerErrors.map((e) => e.provider),
    ]),
  ].filter(Boolean);

  return (
    <View testID="search-discover-results" style={{ paddingTop: 12 }}>
      {chipIds.length > 0 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {chipIds.map((id) => {
            const failed = providerErrors.some((e) => e.provider === id);
            return (
              <View
                key={id}
                testID={`search-discover-provider-${id}`}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 6,
                  height: 28,
                  paddingHorizontal: 10,
                  borderRadius: 14,
                  borderWidth: 1,
                  borderColor: t.border,
                  backgroundColor: t.elevated,
                }}
              >
                {failed ? (
                  <AlertTriangle size={12} color={t.err} />
                ) : (
                  <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: t.ok }} />
                )}
                <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11, color: t.text }}>
                  {providerName(id)}
                </Text>
                <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11, color: t.textMuted }}>
                  {failed ? 'failed' : String(results.filter((r) => r.source === id).length)}
                </Text>
              </View>
            );
          })}
        </View>
      ) : null}
      {providerErrors.length > 0 ? (
        <View testID="search-provider-errors" style={{ marginTop: 12 }}>
          <Banner tone="warn" title={providerErrorSummary(providerErrors)}>
            {results.length > 0
              ? 'Some titles may be missing. Showing results from the others.'
              : 'Try again, or check the source in Settings.'}
          </Banner>
        </View>
      ) : null}
      {results.length === 0 ? (
        <View testID="search-discover-empty" style={{ alignItems: 'center', paddingTop: 40 }}>
          <View
            style={{
              width: 56,
              height: 56,
              borderRadius: 16,
              alignItems: 'center',
              justifyContent: 'center',
              borderWidth: 1,
              borderColor: t.border,
              backgroundColor: t.elevated,
            }}
          >
            <Search size={24} color={t.textMuted} />
          </View>
          <Text
            style={{
              marginTop: 16,
              fontFamily: fonts.sans.semibold,
              fontSize: 16,
              color: t.text,
              textAlign: 'center',
            }}
          >
            {suwayomi
              ? `No results in ${sourceLabel(swSources, sourceId)}`
              : `Nothing found for "${submitted}"`}
          </Text>
          <Text
            style={{
              marginTop: 4,
              fontFamily: fonts.sans.regular,
              fontSize: 14,
              color: t.textMuted,
              textAlign: 'center',
            }}
          >
            {`Check the spelling, try the original title, or search ${type === 'all' ? 'with fewer words' : 'all types'}.`}
          </Text>
          {type !== 'all' && onSearchAllTypes ? (
            <View style={{ marginTop: 16 }}>
              <Button
                testID="search-discover-all-types"
                size="sm"
                label="Search all types"
                onPress={onSearchAllTypes}
              />
            </View>
          ) : null}
        </View>
      ) : (
        <>
          <Text
            style={{
              marginTop: 12,
              fontFamily: fonts.sans.regular,
              fontSize: 13,
              color: t.textMuted,
            }}
          >
            <Text style={{ fontFamily: fonts.sans.semibold, color: t.text }}>
              {`${results.length} ${results.length === 1 ? 'result' : 'results'}`}
            </Text>
            {` for "${submitted}" · in ${tookMs} ms`}
          </Text>
          <View
            style={{
              marginTop: 12,
              flexDirection: 'row',
              flexWrap: 'wrap',
              columnGap: GAP,
              rowGap: 16,
            }}
          >
            {results.map((r) => (
              <HitCard
                key={`${r.source}:${r.sourceId}`}
                h={r}
                width={cardW}
                state={stateOf(r)}
                disabled={!online}
                ids={{
                  open: `search-discover-hit-${r.sourceId}`,
                  add: `search-discover-add-${r.sourceId}`,
                  inLib: `search-discover-inlib-${r.sourceId}`,
                }}
                onOpen={() => setDetail(r)}
                // Suwayomi titles are added through the match step only.
                onQuick={
                  r.suwayomi ? undefined : gate(() => void add(r, joinChoice(r, collection)))
                }
              />
            ))}
          </View>
          {search.hasNextPage ? (
            <View style={{ marginTop: 20, alignItems: 'center' }}>
              <Button
                testID="search-discover-more"
                variant="secondary"
                size="sm"
                label={search.isFetchingNextPage ? 'Loading' : 'Load more'}
                loading={search.isFetchingNextPage}
                disabled={search.isFetchingNextPage}
                onPress={gate(() => void search.fetchNextPage())}
              />
            </View>
          ) : null}
        </>
      )}
      {sheet}
    </View>
  );
}
