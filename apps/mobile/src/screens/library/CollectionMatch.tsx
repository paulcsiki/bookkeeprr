import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AlertTriangle, Check, Lock, Plus } from 'lucide-react-native';
import {
  Badge,
  Button,
  Cover,
  EmptyState,
  PushBar,
  Section,
  Skeleton,
  TextField,
  toast,
  useBottomClearance,
  PinnedFooter,
} from '@/components/kit';
import { useAuth } from '@/auth/AuthContext';
import { resolveAssetUri } from '@/api/asset';
import { ApiError } from '@/api/client';
import { useLibrary } from '@/api/hooks/useLibrary';
import {
  useAssignManyToBookSeries,
  PartialAssignError,
  useBookSeries,
  useBookSeriesMemberMap,
  useConvertToBookSeries,
  useMatchBookSeries,
  useMatchCandidates,
  type CandidatesRequest,
} from '@/api/hooks/useBookSeries';
import type { SeriesSummary } from '@/api/schemas';
import type {
  BookSeriesCandidateType,
  BookSeriesDetailResponseType,
} from '@/api/schemas/book-series';
import { useOnlineGate } from '@/features/system/online';
import { useMe } from '@/api/hooks/useMe';
import { reportWriteError } from '@/features/collections/CollectionSetting';
import {
  appTypeOf,
  bookNoun,
  candidateFacts,
  identityConflictId,
  positionFor,
  SOURCE_LABEL,
} from '@/features/collections/model';
import { useLayout } from '@/responsive/useLayout';
import type { CollectionMatchParams, LibraryStackParamList } from '@/navigation/types';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { TRANSPARENT, hueFromString } from '@/theme/color';

type Nav = NativeStackNavigationProp<LibraryStackParamList>;
type Step = 'titles' | 'match' | 'confirm';
/** The chosen candidate by identity (`candidateKey`), the manual name, or none yet. */
type Choice = string | 'manual' | null;

/** A candidate's identity: stable across refetches and searches, unlike its index. */
export function candidateKey(c: BookSeriesCandidateType): string {
  return `${c.source}:${c.externalId}`;
}

/**
 * Why the candidate list failed, in plain words. A 422 `providers-unavailable`
 * means every provider failed a search (an empty 200 is "nothing found"); a
 * 403 is a permission error (the client never signs out on it).
 */
export function candidatesErrorCopy(err: unknown): string {
  if (err instanceof ApiError) {
    const code = (err.body as { code?: unknown } | null)?.code;
    if (err.status === 422 && code === 'providers-unavailable') {
      return 'Providers are unavailable, try again later.';
    }
    if (err.status === 403) return 'Only admins can match collections.';
    if (err.status === 0) return 'Couldn’t reach the server. Search by name to try again.';
  }
  return 'The providers didn’t answer. Search by name to try again.';
}

/** One title in the preview: its position and where it moves from. */
export type PreviewMember = {
  id: number;
  title: string;
  position: number | null;
  /** The collection it leaves, when it is in another one. */
  movesFrom: string | null;
};

/** The step order for a mode (the confirm step folds into the last pane on two panes). */
export function stepsFor(mode: CollectionMatchParams['mode']): Step[] {
  if (mode === 'match') return ['match', 'confirm'];
  if (mode === 'add') return ['titles', 'confirm'];
  return ['titles', 'match', 'confirm'];
}

/**
 * The candidates request for the match step: a typed search wins; otherwise
 * the chosen titles (convert) or the collection's members (match), falling back
 * to the collection's name when it has no members.
 */
export function candidatesRequest(
  p: CollectionMatchParams,
  picked: readonly number[],
  target: BookSeriesDetailResponseType | undefined,
  search: string,
): CandidatesRequest | null {
  const q = search.trim();
  if (q) return { contentType: p.contentType, query: q };
  if (p.mode === 'convert') {
    return picked.length > 0 ? { contentType: p.contentType, seriesIds: [...picked] } : null;
  }
  if (p.mode === 'match') {
    if (!target) return null;
    const ids = target.books.flatMap((b) => (b.seriesId != null ? [b.seriesId] : []));
    return ids.length > 0
      ? { contentType: p.contentType, seriesIds: ids.slice(0, 50) }
      : { contentType: p.contentType, query: target.name };
  }
  return null;
}

/**
 * Convert standalone titles into a collection, match a collection to a
 * provider, or add titles to a collection (admin). Steps: titles (convert,
 * add), match (convert, match), confirm. On two-pane layouts the confirm
 * preview sits beside the list instead of being its own step.
 */
export default function CollectionMatch() {
  const bottomClearance = useBottomClearance(32);
  const route = useRoute<RouteProp<LibraryStackParamList, 'CollectionMatch'>>();
  const p = route.params;
  const navigation = useNavigation<Nav>();
  const t = useTokens();
  const { twoPane } = useLayout();
  const me = useMe();
  const admin = me.data?.role === 'admin';
  const { gate } = useOnlineGate();
  const { state } = useAuth();
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';
  const type = appTypeOf(p.contentType);
  const audio = p.contentType === 'audiobook';

  const lib = useLibrary();
  const { memberMap, bookSeriesList, isLoading: membersLoading } = useBookSeriesMemberMap();
  const target = useBookSeries(p.mode === 'convert' ? undefined : p.bookSeriesId);
  const steps = stepsFor(p.mode);
  // Two panes: the confirm step is the right pane, never a step of its own.
  const visibleSteps = twoPane ? steps.filter((s) => s !== 'confirm') : steps;
  const [stepIndex, setStepIndex] = useState(0);
  const step = visibleSteps[Math.min(stepIndex, visibleSteps.length - 1)]!;
  const last = stepIndex >= visibleSteps.length - 1;

  // Convert takes at most CONVERT_LIMIT titles per request (server limit). A
  // larger pre-tick from the library selection is capped once the pool is
  // known, after the titles already in a collection are dropped; `overCap`
  // says how many eligible picks the cap left out.
  const [picked, setPicked] = useState<number[]>(p.seriesIds ?? []);
  const [overCap, setOverCap] = useState(0);
  const preTickSettled = useRef(false);
  const pickedSet = useMemo(() => new Set(picked), [picked]);
  const atCap = p.mode === 'convert' && picked.length >= CONVERT_LIMIT;
  const [filter, setFilter] = useState('');
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [choice, setChoice] = useState<Choice>(null);
  const [manualName, setManualName] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Match 409: another collection already has the chosen provider identity.
  const [conflictId, setConflictId] = useState<number | null>(null);

  const nameOfCollection = (id: number | undefined) =>
    id === undefined ? undefined : bookSeriesList.find((b) => b.id === id)?.name;

  // Titles the admin can pick: standalone ones (convert), or any not already
  // in this collection (add; one in another collection moves).
  const pool = useMemo(() => {
    const rows = (lib.data?.rows ?? []).filter((r) => r.contentType === type);
    const eligible = rows.filter((r) => {
      const in_ = memberMap.get(r.id);
      return p.mode === 'add' ? in_ !== p.bookSeriesId : in_ === undefined;
    });
    return eligible.sort((a, b) => a.title.localeCompare(b.title));
  }, [lib.data, memberMap, type, p.mode, p.bookSeriesId]);
  // Once both the library and the memberships are known, drop pre-ticked titles
  // that turned out not to be pickable (already in a collection): they could
  // not be unticked, yet would be sent.
  const poolReady = !lib.isLoading && !membersLoading;
  useEffect(() => {
    if (!poolReady || !lib.data || p.mode === 'match') return;
    const ok = new Set(pool.map((r) => r.id));
    if (!preTickSettled.current) {
      // First time the pool is known: filter the pre-tick, then cap it.
      preTickSettled.current = true;
      const kept = (p.seriesIds ?? []).filter((id) => ok.has(id));
      if (p.mode === 'convert' && kept.length > CONVERT_LIMIT) {
        setOverCap(kept.length - CONVERT_LIMIT);
        setPicked(kept.slice(0, CONVERT_LIMIT));
        return;
      }
    }
    setPicked((cur) => (cur.every((id) => ok.has(id)) ? cur : cur.filter((id) => ok.has(id))));
  }, [poolReady, lib.data, pool, p.mode, p.seriesIds]);
  const shownPool = filter.trim()
    ? pool.filter((r) => r.title.toLowerCase().includes(filter.trim().toLowerCase()))
    : pool;
  const titleOf = (id: number) => (lib.data?.rows ?? []).find((r) => r.id === id);

  // Candidates stay loaded through the confirm step (same request, cached).
  const wantsCandidates = p.mode !== 'add' && (step !== 'titles' || (twoPane && last));
  const req = wantsCandidates ? candidatesRequest(p, picked, target.data, search) : null;
  const cands = useMatchCandidates(req);
  const candidates = cands.data?.candidates ?? [];
  // The chosen candidate (found by identity, so a refetch or a new search that
  // reorders the list keeps it); else the top one; convert falls back to a
  // manual name.
  const chosenIndex =
    choice !== null && choice !== 'manual'
      ? candidates.findIndex((c) => candidateKey(c) === choice)
      : -1;
  const resolved: number | 'manual' | null =
    choice === 'manual'
      ? 'manual'
      : chosenIndex >= 0
        ? chosenIndex
        : candidates.length > 0
          ? 0
          : p.mode === 'convert' && !cands.isLoading
            ? 'manual'
            : null;
  const candidate: BookSeriesCandidateType | null =
    typeof resolved === 'number' ? (candidates[resolved] ?? null) : null;

  const convert = useConvertToBookSeries();
  const match = useMatchBookSeries();
  const assignMany = useAssignManyToBookSeries();
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const busy = convert.isPending || match.isPending || assignMany.isPending;

  // ---- preview ------------------------------------------------------------
  const memberIds =
    p.mode === 'match'
      ? (target.data?.books ?? []).flatMap((b) => (b.seriesId != null ? [b.seriesId] : []))
      : picked;
  const members: PreviewMember[] = memberIds.map((id) => {
    const row = titleOf(id);
    const book = target.data?.books.find((b) => b.seriesId === id);
    const title = row?.title ?? book?.title ?? `#${id}`;
    const catalogue = candidate?.entries ?? (p.mode === 'add' ? (target.data?.books ?? []) : []);
    const position =
      positionFor(title, catalogue) ?? (p.mode === 'match' ? (book?.position ?? null) : null);
    const from = memberMap.get(id);
    const leaving = from !== undefined && from !== p.bookSeriesId;
    return {
      id,
      title,
      position,
      movesFrom: leaving ? (nameOfCollection(from) ?? 'another collection') : null,
    };
  });
  const previewName =
    p.mode === 'add'
      ? (target.data?.name ?? '')
      : resolved === 'manual'
        ? manualName.trim()
        : (candidate?.name ?? '');
  const canConfirm =
    !busy &&
    (p.mode === 'add'
      ? picked.length > 0 && !!target.data
      : p.mode === 'match'
        ? candidate !== null && !!target.data
        : picked.length > 0 &&
          (candidate !== null || (resolved === 'manual' && !!manualName.trim())));

  // ---- actions ------------------------------------------------------------
  const done = (bookSeriesId: number) => {
    if (p.mode === 'convert') {
      navigation.replace('BookSeriesDetail', { bookSeriesId: String(bookSeriesId) });
    } else {
      navigation.goBack();
    }
  };
  const confirm = gate(() => {
    if (!canConfirm) return;
    setError(null);
    setConflictId(null);
    const onError = (err: unknown) =>
      reportWriteError(err, 'Couldn’t change the collection. Check the server.', setError);
    if (p.mode === 'convert') {
      const body = candidate
        ? { seriesIds: picked, candidate }
        : { seriesIds: picked, manualName: manualName.trim() };
      convert.mutate(body, {
        onSuccess: (res) => {
          toast({
            message: res.merged ? 'Added to the existing collection' : 'Collection created',
            sub:
              res.moved.length > 0
                ? `${res.moved.length} moved from another collection`
                : undefined,
            tone: 'ok',
          });
          done(res.bookSeriesId);
        },
        onError,
      });
      return;
    }
    if (p.mode === 'match' && candidate && p.bookSeriesId != null) {
      const id = p.bookSeriesId;
      match.mutate(
        { bookSeriesId: id, candidate },
        {
          onSuccess: (d) => {
            toast({ message: `Matched to ${d.name}`, tone: 'ok' });
            done(id);
          },
          onError: (err) => {
            const other = identityConflictId(err);
            if (other === null) return onError(err);
            setConflictId(other);
            const name = nameOfCollection(other);
            setError(
              `${name ?? 'Another collection'} is already matched to ${candidate.name}. Open it to add these titles there, or pick another saga.`,
            );
          },
        },
      );
      return;
    }
    if (p.mode === 'add' && p.bookSeriesId != null) {
      const id = p.bookSeriesId;
      // The batch outcome rides the mutateAsync promise: per-call mutate
      // callbacks are skipped once this screen unmounts, and leaving mid-batch
      // must still say how many went in. Gone, nothing navigates.
      assignMany
        .mutateAsync({
          bookSeriesId: id,
          titles: members.map((m) =>
            m.position != null ? { seriesId: m.id, position: m.position } : { seriesId: m.id },
          ),
        })
        .then(
          ({ added, moved }) => {
            toast({
              message: `Added ${added} ${bookNoun(p.contentType, added)}`,
              sub: moved > 0 ? `${moved} moved from another collection` : undefined,
              tone: 'ok',
            });
            if (mountedRef.current) done(id);
          },
          (err: unknown) => {
            const partial = err instanceof PartialAssignError ? err : null;
            if (partial && partial.added > 0) {
              toast({ message: `Added ${partial.added} of ${members.length}`, tone: 'info' });
            }
            if (mountedRef.current) onError(partial ? partial.cause : err);
            else if (!partial || partial.added === 0) {
              toast({ message: 'Couldn’t add the titles to the collection', tone: 'err' });
            }
          },
        );
    }
  });

  const back = () => {
    if (stepIndex > 0) setStepIndex(stepIndex - 1);
    else navigation.goBack();
  };
  const next = () => {
    setError(null);
    setStepIndex(stepIndex + 1);
  };
  const nextDisabled =
    (step === 'titles' && (picked.length === 0 || !poolReady)) ||
    (step === 'match' &&
      (p.mode === 'match'
        ? candidate === null
        : candidate === null && !(resolved === 'manual' && manualName.trim())));

  const title =
    p.mode === 'convert'
      ? 'New collection'
      : p.mode === 'match'
        ? 'Match to provider'
        : 'Add titles';

  if (!admin) {
    // Unknown role (still loading): an empty frame, not a lock-out flash.
    if (me.isLoading) {
      return <View testID="collection-match-screen" style={{ flex: 1, backgroundColor: t.bg }} />;
    }
    return (
      <View testID="collection-match-screen" style={{ flex: 1, backgroundColor: t.bg }}>
        <PushBar
          backLabel="Back"
          onBack={() => navigation.goBack()}
          title={title}
          scrolled={false}
        />
        <View style={{ flex: 1, justifyContent: 'center' }}>
          <EmptyState layout="screen" icon={Lock} title="Only admins can change collections" />
        </View>
      </View>
    );
  }

  // ---- panes --------------------------------------------------------------
  // The titles step is its own virtualized list (a library can hold thousands
  // of books), so it is the scroll container rather than a pane in one.
  const titlesHeader = (
    <Section title={audio ? 'Pick the audiobooks' : 'Pick the books'}>
      <TextField
        testID="collection-titles-filter"
        label="Filter"
        value={filter}
        onChangeText={setFilter}
        placeholder="Title"
        autoCorrect={false}
      />
      {p.mode === 'convert' ? (
        <Text
          testID="collection-titles-limit"
          style={{
            marginTop: 8,
            fontFamily: fonts.sans.regular,
            fontSize: 13,
            color: atCap ? t.text : t.textMuted,
          }}
        >
          {overCap > 0
            ? `Up to ${CONVERT_LIMIT} at a time: ${CONVERT_LIMIT} of the ${CONVERT_LIMIT + overCap} you picked are ticked. `
            : `Up to ${CONVERT_LIMIT} at a time. `}
          <Text style={{ fontFamily: fonts.mono.regular }}>
            {picked.length}/{CONVERT_LIMIT}
          </Text>
        </Text>
      ) : null}
      <View style={{ height: 12 }} />
    </Section>
  );
  const titlesEmpty = !poolReady ? (
    // Until the memberships load, titles already in a collection
    // would show as pickable.
    <View testID="collection-titles-loading" style={{ gap: 10 }}>
      <Skeleton height={52} />
      <Skeleton height={52} />
      <Skeleton height={52} />
    </View>
  ) : (
    <Text
      testID="collection-titles-empty"
      style={{
        paddingVertical: 24,
        fontFamily: fonts.sans.regular,
        fontSize: 14,
        color: t.textMuted,
      }}
    >
      {p.mode === 'convert'
        ? `No standalone ${audio ? 'audiobooks' : 'books'} to group.`
        : `No other ${audio ? 'audiobooks' : 'books'} to add.`}
    </Text>
  );
  const titlesList = (padH: number) => (
    <FlatList
      testID="collection-titles"
      style={{ flex: 1 }}
      data={poolReady ? shownPool : []}
      keyExtractor={(r) => String(r.id)}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ paddingHorizontal: padH, paddingBottom: bottomClearance }}
      initialNumToRender={20}
      windowSize={7}
      ListHeaderComponent={titlesHeader}
      ListEmptyComponent={titlesEmpty}
      extraData={pickedSet}
      renderItem={({ item: r }) => {
        const checked = pickedSet.has(r.id);
        const from = memberMap.get(r.id);
        return (
          <TitleRow
            s={r}
            serverUrl={serverUrl}
            checked={checked}
            disabled={!checked && atCap}
            note={
              from !== undefined ? `In ${nameOfCollection(from) ?? 'another collection'}` : null
            }
            onToggle={() =>
              setPicked((cur) =>
                cur.includes(r.id)
                  ? cur.filter((x) => x !== r.id)
                  : p.mode === 'convert' && cur.length >= CONVERT_LIMIT
                    ? cur
                    : [...cur, r.id],
              )
            }
          />
        );
      }}
    />
  );

  const matchPane = (
    <View testID="collection-candidates">
      <Section title="Match to a saga">
        <TextField
          testID="collection-match-search"
          label="Search providers"
          value={searchText}
          onChangeText={setSearchText}
          placeholder={
            audio
              ? 'Saga or author on iTunes and Audible'
              : 'Saga or author on Open Library and Google Books'
          }
          returnKeyType="search"
          autoCorrect={false}
          onSubmitEditing={() => setSearch(searchText)}
        />
        <View style={{ marginTop: 12, gap: 8 }}>
          {cands.isLoading ? (
            <View testID="collection-match-loading" style={{ gap: 10 }}>
              <Skeleton height={72} />
              <Skeleton height={72} />
            </View>
          ) : candidates.length === 0 ? (
            <Text
              testID="collection-match-none"
              style={{
                fontFamily: fonts.sans.regular,
                fontSize: 13.5,
                lineHeight: 19,
                color: t.textMuted,
              }}
            >
              {cands.isError
                ? candidatesErrorCopy(cands.error)
                : 'No sagas found. Try searching by name.'}
              {p.mode === 'convert' ? ' You can also create it without matching.' : ''}
            </Text>
          ) : (
            candidates.map((c, i) => (
              <CandidateRow
                key={`${c.source}:${c.externalId}`}
                c={c}
                index={i}
                selected={resolved === i}
                facts={candidateFacts(c, req && 'seriesIds' in req ? req.seriesIds.length : 0)}
                onPress={() => {
                  setChoice(candidateKey(c));
                  setConflictId(null);
                  setError(null);
                }}
              />
            ))
          )}
          {p.mode === 'convert' ? (
            <View
              style={{
                borderRadius: 14,
                borderWidth: 1,
                borderColor: resolved === 'manual' ? t.primary : t.border,
                backgroundColor: t.surface,
              }}
            >
              <Pressable
                testID="collection-match-manual"
                accessibilityRole="radio"
                accessibilityState={{ checked: resolved === 'manual' }}
                onPress={() => {
                  setChoice('manual');
                  if (!manualName.trim()) {
                    const first = picked[0] !== undefined ? titleOf(picked[0]) : undefined;
                    if (first) setManualName(first.title);
                  }
                }}
                style={{
                  minHeight: 52,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  paddingHorizontal: 14,
                }}
              >
                <Plus size={18} color={t.primary} />
                <Text
                  style={{ flex: 1, fontFamily: fonts.sans.medium, fontSize: 15, color: t.text }}
                >
                  Create without matching
                </Text>
                {resolved === 'manual' ? <Check size={16} color={t.primary} /> : null}
              </Pressable>
              {resolved === 'manual' ? (
                <View style={{ paddingHorizontal: 14, paddingBottom: 14 }}>
                  <TextField
                    testID="collection-match-manual-name"
                    label="Collection name"
                    value={manualName}
                    onChangeText={setManualName}
                    maxLength={200}
                    autoCapitalize="words"
                  />
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      </Section>
    </View>
  );

  const preview = (
    <ConfirmPreview
      mode={p.mode}
      contentType={p.contentType}
      serverUrl={serverUrl}
      name={previewName}
      coverUrl={candidate?.coverUrl ?? target.data?.coverUrl ?? null}
      description={
        candidate?.description ?? (p.mode === 'add' ? (target.data?.description ?? null) : null)
      }
      oldName={p.mode === 'match' ? (target.data?.name ?? null) : null}
      oldSource={p.mode === 'match' ? (target.data?.source ?? null) : null}
      newSource={candidate?.source ?? (resolved === 'manual' ? 'manual' : null)}
      members={members}
    />
  );

  const footer = (primary: 'next' | 'confirm') => (
    <PinnedFooter>
      {error ? (
        <Text
          testID="collection-match-error"
          style={{ fontFamily: fonts.sans.regular, fontSize: 13, color: t.err }}
        >
          {error}
        </Text>
      ) : null}
      {primary === 'confirm' && conflictId !== null ? (
        <Button
          testID="collection-match-open-existing"
          label="Open that collection"
          variant="secondary"
          onPress={() =>
            navigation.replace('BookSeriesDetail', { bookSeriesId: String(conflictId) })
          }
        />
      ) : null}
      {primary === 'next' ? (
        <Button
          testID="collection-match-next"
          label="Next"
          disabled={nextDisabled}
          onPress={next}
        />
      ) : (
        <Button
          testID="collection-match-confirm"
          label={
            p.mode === 'convert'
              ? 'Create collection'
              : p.mode === 'match'
                ? 'Match collection'
                : `Add ${picked.length} ${bookNoun(p.contentType, picked.length)}`
          }
          disabled={!canConfirm}
          loading={busy}
          onPress={confirm}
        />
      )}
    </PinnedFooter>
  );

  const stepBody = step === 'match' ? matchPane : preview;

  return (
    <View testID="collection-match-screen" style={{ flex: 1, backgroundColor: t.bg }}>
      <PushBar backLabel={stepIndex > 0 ? 'Back' : 'Cancel'} onBack={back} title={title} scrolled />
      {twoPane ? (
        <View testID="collection-match-split" style={{ flex: 1, flexDirection: 'row' }}>
          <View style={{ flex: 1 }}>
            {step === 'titles' ? (
              titlesList(32)
            ) : (
              <ScrollView
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ paddingHorizontal: 32, paddingBottom: bottomClearance }}
              >
                {stepBody}
              </ScrollView>
            )}
            {!last ? footer('next') : null}
          </View>
          <View style={{ width: 1, backgroundColor: t.border }} />
          <View style={{ flex: 1 }}>
            <ScrollView
              contentContainerStyle={{ paddingHorizontal: 32, paddingBottom: bottomClearance }}
            >
              {preview}
            </ScrollView>
            {footer('confirm')}
          </View>
        </View>
      ) : (
        <>
          {step === 'titles' ? (
            titlesList(20)
          ) : (
            <ScrollView
              style={{ flex: 1 }}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: bottomClearance }}
            >
              {stepBody}
            </ScrollView>
          )}
          {footer(step === 'confirm' ? 'confirm' : 'next')}
        </>
      )}
    </View>
  );
}

/** The convert route takes at most this many titles per request. */
export const CONVERT_LIMIT = 50;

function TitleRow({
  s,
  serverUrl,
  checked,
  disabled = false,
  note,
  onToggle,
}: {
  s: SeriesSummary;
  serverUrl: string;
  checked: boolean;
  /** Convert's 50-title cap is reached: unticked rows can't be ticked. */
  disabled?: boolean;
  note: string | null;
  onToggle: () => void;
}) {
  const t = useTokens();
  return (
    <Pressable
      testID={`collection-title-${s.id}`}
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      accessibilityLabel={s.title}
      onPress={onToggle}
      disabled={disabled}
      style={({ pressed }) => ({
        opacity: disabled ? 0.5 : 1,
        minHeight: 60,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 6,
        borderBottomWidth: 1,
        borderBottomColor: t.border,
        backgroundColor: pressed ? t.hover : TRANSPARENT,
      })}
    >
      <View
        style={{
          width: 22,
          height: 22,
          borderRadius: 6,
          borderWidth: 2,
          borderColor: checked ? t.primary : t.input,
          backgroundColor: checked ? t.primary : TRANSPARENT,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {checked ? <Check size={13} color={t.primaryFg} strokeWidth={3.5} /> : null}
      </View>
      <View style={{ width: 32 }}>
        <Cover
          uri={resolveAssetUri(serverUrl, s.coverUrl)}
          hue={hueFromString(s.title)}
          type={s.contentType}
          size="sm"
          radius={4}
        />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          numberOfLines={1}
          style={{ fontFamily: fonts.sans.medium, fontSize: 15, color: t.text }}
        >
          {s.title}
        </Text>
        {note ? (
          <Text
            numberOfLines={1}
            style={{ fontFamily: fonts.sans.regular, fontSize: 12.5, color: t.textMuted }}
          >
            {note}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
}

function CandidateRow({
  c,
  index,
  selected,
  facts,
  onPress,
}: {
  c: BookSeriesCandidateType;
  index: number;
  selected: boolean;
  facts: string;
  onPress: () => void;
}) {
  const t = useTokens();
  return (
    <Pressable
      testID={`collection-match-candidate-${index}`}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={`${c.name}, ${SOURCE_LABEL[c.source] ?? c.source}${facts ? `, ${facts}` : ''}`}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 10,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: selected ? t.primary : t.border,
        backgroundColor: pressed ? t.hover : t.surface,
      })}
    >
      <View style={{ width: 40 }}>
        <Cover
          uri={c.coverUrl}
          hue={hueFromString(c.name)}
          title={c.name}
          type={appTypeOf(c.contentType)}
          size="sm"
          radius={4}
        />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text
          numberOfLines={2}
          style={{ fontFamily: fonts.sans.semibold, fontSize: 15, color: t.text }}
        >
          {c.name}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Badge tone="neutral">{SOURCE_LABEL[c.source] ?? c.source}</Badge>
          {facts ? (
            <Text
              testID={`collection-match-candidate-${index}-facts`}
              style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: t.textMuted }}
            >
              {facts}
            </Text>
          ) : null}
        </View>
      </View>
      <View style={{ width: 18, alignItems: 'center' }}>
        {selected ? <Check size={16} color={t.primary} /> : null}
      </View>
    </Pressable>
  );
}

/** The confirm preview: identity, old vs new (match), members with positions and move warnings. */
function ConfirmPreview({
  mode,
  contentType,
  serverUrl,
  name,
  coverUrl,
  description,
  oldName,
  oldSource,
  newSource,
  members,
}: {
  mode: CollectionMatchParams['mode'];
  contentType: CollectionMatchParams['contentType'];
  serverUrl: string;
  name: string;
  coverUrl: string | null;
  description: string | null;
  oldName: string | null;
  oldSource: string | null;
  newSource: string | null;
  members: PreviewMember[];
}) {
  const t = useTokens();
  return (
    <View testID="collection-match-preview">
      <Section title={mode === 'add' ? 'Adding to' : 'Preview'}>
        <View style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-end' }}>
          <View style={{ width: 72 }}>
            <Cover
              uri={resolveAssetUri(serverUrl, coverUrl)}
              hue={hueFromString(name || 'collection')}
              title={name || undefined}
              type={appTypeOf(contentType)}
              radius={8}
            />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
            <Text
              numberOfLines={3}
              style={{
                fontFamily: fonts.display.semibold,
                fontSize: 20,
                lineHeight: 24,
                color: name ? t.text : t.textMuted,
              }}
            >
              {name || 'Pick a saga or a name'}
            </Text>
            {newSource ? (
              <Badge tone="neutral">{SOURCE_LABEL[newSource] ?? newSource}</Badge>
            ) : null}
          </View>
        </View>
        {oldName ? (
          <Text
            testID="collection-match-old"
            style={{
              marginTop: 10,
              fontFamily: fonts.sans.regular,
              fontSize: 13,
              color: t.textMuted,
            }}
          >
            {`Was ${oldName}${oldSource ? ` · ${SOURCE_LABEL[oldSource] ?? oldSource}` : ''}`}
          </Text>
        ) : null}
        {description ? (
          <Text
            numberOfLines={4}
            style={{
              marginTop: 12,
              fontFamily: fonts.sans.regular,
              fontSize: 14,
              lineHeight: 20,
              color: t.text,
            }}
          >
            {description}
          </Text>
        ) : null}
      </Section>
      <Section title={`${members.length} ${bookNoun(contentType, members.length)}`}>
        {members.length === 0 ? (
          <Text style={{ fontFamily: fonts.sans.regular, fontSize: 14, color: t.textMuted }}>
            {mode === 'match' ? 'No titles in this collection yet.' : 'Nothing picked yet.'}
          </Text>
        ) : (
          members.map((m) => (
            <View
              key={m.id}
              testID={`collection-preview-${m.id}`}
              style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: t.border }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Text
                  style={{
                    width: 44,
                    fontFamily: fonts.mono.regular,
                    fontSize: 12.5,
                    color: m.position != null ? t.text : t.textMuted,
                  }}
                >
                  {m.position != null ? `#${m.position}` : '-'}
                </Text>
                <Text
                  numberOfLines={1}
                  style={{ flex: 1, fontFamily: fonts.sans.regular, fontSize: 14.5, color: t.text }}
                >
                  {m.title}
                </Text>
              </View>
              {m.position == null && mode !== 'match' ? (
                <Text
                  style={{
                    marginLeft: 54,
                    fontFamily: fonts.sans.regular,
                    fontSize: 12,
                    color: t.textMuted,
                  }}
                >
                  No position match
                </Text>
              ) : null}
              {m.movesFrom ? (
                <View
                  testID={`collection-preview-${m.id}-moves`}
                  style={{
                    marginLeft: 54,
                    marginTop: 4,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <AlertTriangle size={13} color={t.warn} />
                  <Text
                    style={{
                      flex: 1,
                      fontFamily: fonts.sans.regular,
                      fontSize: 12.5,
                      color: t.text,
                    }}
                  >
                    {`Moves out of ${m.movesFrom}`}
                  </Text>
                </View>
              ) : null}
            </View>
          ))
        )}
      </Section>
    </View>
  );
}
