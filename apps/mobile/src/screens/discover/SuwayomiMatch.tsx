import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import {
  useNavigation,
  useRoute,
  type NavigationProp,
  type RouteProp,
} from '@react-navigation/native';
import { Check, KeyRound, Link2, Search } from 'lucide-react-native';
import {
  AdaptiveSheet,
  Badge,
  Button,
  Cover,
  Screen,
  Segmented,
  TextField,
  useBottomClearance,
} from '@/components/kit';
import { useOneSheetAtATime } from '@/components/kit/useOneSheetAtATime';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { useLayout } from '@/responsive/useLayout';
import { useAuth } from '@/auth/AuthContext';
import { resolveAssetUri } from '@/api/asset';
import { suwayomiThumbPath } from '@/api/hooks/useDiscoverSearch';
import { useDiscoverSources } from '@/api/hooks/useDiscoverSources';
import { useSuwayomiMatch, type SuwayomiCandidate } from '@/api/hooks/useSuwayomi';
import type { AppTabsParamList, DiscoverStackParamList } from '@/navigation/types';
import { openSettingsPage } from '@/navigation/openSettingsPage';
import { useOnlineGate } from '@/features/system/online';
import { comicVineReady } from '@/features/discover/model';
import { seriesOpener } from '@/features/discover/useDiscoverAdd';
import { GranularitySheet } from '@/features/settings/suwayomi/GranularitySheet';
import {
  candidateFacts,
  fallbackInput,
  linkBody,
  suwayomiFacts,
} from '@/features/discover/suwayomi/model';
import { isForbidden, suwayomiErrorMessage } from '@/features/discover/suwayomi/parts';
import { useSuwayomiAdd } from '@/features/discover/suwayomi/useSuwayomiAdd';
import { AddOptionsPanel, useAddOptionsState } from '@/features/discover/suwayomi/AddOptionsPanel';
import type { AddBodyInput } from '@/api/add-body';
import type { DiscoverResultItem } from '@/api/hooks/useDiscoverSearch';

type Selection = number | 'none';

/** The candidate that is picked: the user's, else the best one (or the source's details for manga). */
export function effectiveSelection(
  selected: Selection | null,
  candidates: number,
  allowNoMatch: boolean,
  settled: boolean,
): Selection | null {
  if (selected !== null) return selected;
  if (candidates > 0) return 0;
  return allowNoMatch && settled ? 'none' : null;
}

/** A candidate as an add body input (its own type: a manga or a ComicVine comic). */
function candidateInput(r: DiscoverResultItem): AddBodyInput {
  return {
    contentType: r.contentType,
    sourceId: r.sourceId,
    title: r.title,
    author: r.author,
    year: r.year,
    isbn: r.isbn,
    coverUrl: r.coverUrl,
    sources: r.sources ?? null,
    malId: r.malId ?? null,
    status: r.status ?? null,
    description: r.description ?? null,
  };
}

function CandidateRow({
  index,
  c,
  on,
  onPress,
}: {
  index: number;
  c: SuwayomiCandidate;
  on: boolean;
  onPress: () => void;
}) {
  const t = useTokens();
  const facts = candidateFacts(c.result);
  return (
    <Pressable
      testID={`suwayomi-match-candidate-${index}`}
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      accessibilityLabel={c.result.title}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 10,
        borderRadius: 14,
        borderWidth: on ? 2 : 1,
        borderColor: on ? t.primary : t.border,
        backgroundColor: pressed ? t.hover : t.elevated,
      })}
    >
      <View style={{ width: 40 }}>
        <Cover
          uri={c.result.coverUrl}
          title={c.result.title}
          type={c.result.contentType}
          size="sm"
        />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text
          numberOfLines={2}
          style={{ fontFamily: fonts.sans.medium, fontSize: 14.5, color: t.text }}
        >
          {c.result.title}
        </Text>
        {facts ? (
          <Text
            numberOfLines={1}
            style={{ fontFamily: fonts.mono.regular, fontSize: 11, color: t.textMuted }}
          >
            {facts}
          </Text>
        ) : null}
        {c.library ? (
          <View style={{ marginTop: 2 }}>
            <Badge tone="ok" icon={Check}>
              In library
            </Badge>
          </View>
        ) : null}
      </View>
      {on ? <Check size={18} color={t.primary} /> : null}
    </Pressable>
  );
}

/**
 * Suwayomi add, step one (web MatchStep, pushed on the Discover stack): the
 * source manga, a Manga / Comic toggle seeded from Discover's type, a title
 * search prefilled with its title, and the metadata candidates with the best
 * one preselected. Manga can fall back to the source's own details; comics
 * need ComicVine. A candidate already in the library links that series
 * instead of adding a duplicate. Continue opens the Add options (side by side
 * on two-pane tablets); the create carries the Suwayomi link.
 * testIDs: `screen-suwayomi-match`, `suwayomi-match-type`,
 * `suwayomi-match-candidate-<i>`, `suwayomi-match-none`,
 * `suwayomi-match-continue`, `suwayomi-match-link`, `suwayomi-add-confirm`.
 */
export default function SuwayomiMatch() {
  const t = useTokens();
  const layout = useLayout();
  const twoPane = layout.isTablet && layout.twoPane;
  const nav = useNavigation();
  const { params: p } = useRoute<RouteProp<DiscoverStackParamList, 'SuwayomiMatch'>>();
  const { state } = useAuth();
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';
  const { gate } = useOnlineGate();
  const bottom = useBottomClearance(32);
  const sources = useDiscoverSources();

  const [type, setType] = useState<'manga' | 'comic'>(p.contentType);
  const [text, setText] = useState(p.title);
  const [q, setQ] = useState(p.title);
  const [selected, setSelected] = useState<Selection | null>(null);
  const [optionsOpen, setOptionsOpen] = useState(false);

  const comicsLocked = type === 'comic' && !comicVineReady(sources.data?.sources);
  const match = useSuwayomiMatch({
    contentType: type,
    q,
    sourceId: p.sourceId,
    mangaId: p.mangaId,
    // Comics wait for the sources (is ComicVine set up?) before searching.
    enabled: !comicsLocked && !(type === 'comic' && sources.isPending),
  });
  const candidates = match.data?.candidates ?? [];
  const allowNoMatch = type === 'manga';
  const settled = match.isSuccess || match.isError;
  const effective = effectiveSelection(selected, candidates.length, allowNoMatch, settled);
  const picked = typeof effective === 'number' ? candidates[effective] : undefined;
  const library = picked?.library ?? null;
  const linked = match.data?.linkedSeries ?? null;
  const link = useMemo(() => linkBody(p), [p]);
  const input: AddBodyInput | null =
    effective === 'none' ? fallbackInput(p) : picked ? candidateInput(picked.result) : null;

  const options = useAddOptionsState(type);
  const done = () => {
    setOptionsOpen(false);
    nav.goBack();
  };
  const flow = useSuwayomiAdd(done);
  // The volumes/chapters question replaces the Add options sheet: one at a
  // time, the second only once the first has gone (iOS drops it otherwise).
  const sheets = useOneSheetAtATime(optionsOpen && !twoPane, flow.ask !== null);
  const resultKey = `manga:suwayomi:${p.sourceId}:${p.mangaId}`;

  const tabNav = () => nav.getParent<NavigationProp<AppTabsParamList>>();
  const openSeries = (id: number) => seriesOpener(nav)?.(String(id));
  const thumb = resolveAssetUri(serverUrl, suwayomiThumbPath(p.thumbnailUrl));

  const addNow = gate(() => {
    if (!input) return;
    const profileId = options.choice.profileId;
    if (profileId === undefined) return;
    void flow.create({
      input,
      link,
      profileId,
      groupId: options.choice.groupId,
      options: options.optionsFor(input.contentType),
      resultKey,
    });
  });
  const linkNow = gate(() => {
    if (library) void flow.linkExisting(library, link, resultKey);
  });
  const cont = gate(() => setOptionsOpen(true));

  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ width: 52 }}>
        <Cover uri={thumb} title={p.title} type={type} size="sm" />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          numberOfLines={2}
          style={{ fontFamily: fonts.sans.semibold, fontSize: 16, color: t.text }}
        >
          {p.title}
        </Text>
        <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11, color: t.textMuted }}>
          {suwayomiFacts(p.sourceName, p.lang, p.chapterCount)}
        </Text>
      </View>
    </View>
  );

  const list = comicsLocked ? (
    <View
      testID="suwayomi-match-comicvine"
      style={{
        padding: 16,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.surface,
        gap: 8,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <KeyRound size={18} color={t.comic} />
        <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 15, color: t.text }}>
          Comic matching needs ComicVine
        </Text>
      </View>
      <Text style={{ fontFamily: fonts.sans.regular, fontSize: 13.5, color: t.textMuted }}>
        Comics are built from a ComicVine match. Add a free ComicVine API key, or add this title as
        manga.
      </Text>
      <View style={{ alignSelf: 'flex-start' }}>
        <Button
          testID="suwayomi-match-comicvine-key"
          size="sm"
          variant="secondary"
          label="Add API key"
          onPress={() => {
            const tn = tabNav();
            if (tn) openSettingsPage(tn, 'MetadataSources', { provider: 'comicvine' });
          }}
        />
      </View>
    </View>
  ) : (
    <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
      {match.isLoading ? (
        <View testID="suwayomi-match-loading" style={{ gap: 8 }}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={{ height: 72, borderRadius: 14, backgroundColor: t.elevated2 }} />
          ))}
        </View>
      ) : null}
      {match.isError ? (
        <Text
          testID="suwayomi-match-error"
          style={{ fontFamily: fonts.sans.regular, fontSize: 13.5, color: t.err }}
        >
          {isForbidden(match.error)
            ? 'Only admins can use Suwayomi.'
            : suwayomiErrorMessage(match.error)}
        </Text>
      ) : null}
      {match.isSuccess && candidates.length === 0 ? (
        <Text
          testID="suwayomi-match-empty"
          style={{ fontFamily: fonts.sans.regular, fontSize: 13.5, color: t.textMuted }}
        >
          No matches for this title.
        </Text>
      ) : null}
      {candidates.map((c, i) => (
        <CandidateRow
          key={`${c.result.source}:${c.result.sourceId}`}
          index={i}
          c={c}
          on={effective === i}
          onPress={() => setSelected(i)}
        />
      ))}
      {allowNoMatch && settled ? (
        <Pressable
          testID="suwayomi-match-none"
          accessibilityRole="radio"
          accessibilityState={{ checked: effective === 'none' }}
          onPress={() => setSelected('none')}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            minHeight: 52,
            paddingHorizontal: 14,
            borderRadius: 14,
            borderWidth: effective === 'none' ? 2 : 1,
            borderColor: effective === 'none' ? t.primary : t.border,
            backgroundColor: pressed ? t.hover : t.elevated,
          })}
        >
          <Text style={{ flex: 1, fontFamily: fonts.sans.regular, fontSize: 14.5, color: t.text }}>
            No match - use the source&apos;s details
          </Text>
          {effective === 'none' ? <Check size={18} color={t.primary} /> : null}
        </Pressable>
      ) : null}
    </View>
  );

  const libraryNote = library ? (
    <View
      testID="suwayomi-match-library"
      style={{
        padding: 12,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.surface,
      }}
    >
      <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 14, color: t.text }}>
        {library.kind === 'id'
          ? 'Already in your library'
          : 'A series with this title is in your library'}
      </Text>
      <Text style={{ fontFamily: fonts.sans.regular, fontSize: 13.5, color: t.textMuted }}>
        {library.title}
      </Text>
    </View>
  ) : null;

  const busy = flow.busy;
  const profileMissing = options.choice.profileId === undefined;
  const actions = library ? (
    <View style={{ gap: 8 }}>
      <Button
        testID="suwayomi-match-link"
        size="lg"
        icon={Link2}
        label={`Link ${library.title}`}
        loading={busy}
        disabled={busy}
        onPress={linkNow}
      />
      {library.kind === 'title' ? (
        <Button
          testID="suwayomi-match-continue"
          variant="secondary"
          size="lg"
          label="Add anyway"
          disabled={busy || input === null}
          onPress={twoPane ? addNow : cont}
        />
      ) : null}
    </View>
  ) : twoPane ? (
    <Button
      testID="suwayomi-add-confirm"
      size="lg"
      label="Add to library"
      loading={busy}
      disabled={busy || input === null || profileMissing || options.profilesLoading}
      onPress={addNow}
    />
  ) : (
    <Button
      testID="suwayomi-match-continue"
      size="lg"
      label="Continue"
      disabled={busy || input === null}
      onPress={cont}
    />
  );

  const leftPane = (
    <View style={{ gap: 16 }}>
      {header}
      <Segmented
        testID="suwayomi-match-type"
        label="Content type"
        value={type}
        onChange={(v) => {
          setType(v);
          setSelected(null);
        }}
        options={[
          { value: 'manga', label: 'Manga' },
          { value: 'comic', label: 'Comic' },
        ]}
      />
      {linked ? (
        <Pressable
          testID="suwayomi-match-linked"
          accessibilityRole="link"
          onPress={() => openSeries(linked.seriesId)}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            padding: 12,
            borderRadius: 14,
            backgroundColor: t.elevated2,
          }}
        >
          <Link2 size={16} color={t.textMuted} />
          <Text style={{ flex: 1, fontFamily: fonts.sans.regular, fontSize: 13.5, color: t.text }}>
            Already linked to{' '}
            <Text style={{ fontFamily: fonts.sans.semibold, color: t.primary }}>
              {linked.title}
            </Text>
          </Text>
        </Pressable>
      ) : null}
      {comicsLocked ? null : (
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <TextField
              testID="suwayomi-match-q"
              label="Search text"
              value={text}
              onChangeText={setText}
              returnKeyType="search"
              onSubmitEditing={() => {
                const next = text.trim();
                if (!next) return;
                setQ(next);
                setSelected(null);
              }}
            />
          </View>
          <Button
            testID="suwayomi-match-search"
            variant="secondary"
            size="md"
            icon={Search}
            label="Search"
            disabled={match.isFetching || text.trim() === ''}
            onPress={() => {
              setQ(text.trim());
              setSelected(null);
            }}
          />
        </View>
      )}
      {list}
      {!allowNoMatch && !comicsLocked ? (
        <Text style={{ fontFamily: fonts.sans.regular, fontSize: 12.5, color: t.textMuted }}>
          Comics need a ComicVine match.
        </Text>
      ) : null}
      {libraryNote}
      {twoPane ? null : actions}
    </View>
  );

  return (
    <Screen
      testID="screen-suwayomi-match"
      title="Pick a match"
      eyebrow="Add from Suwayomi"
      back={{ label: 'Discover', onPress: () => nav.goBack() }}
      scroll={false}
    >
      {twoPane ? (
        <View
          testID="suwayomi-match-two-pane"
          style={{ flex: 1, flexDirection: 'row', gap: 24, paddingHorizontal: 32 }}
        >
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingBottom: bottom }}
            keyboardShouldPersistTaps="handled"
          >
            {leftPane}
          </ScrollView>
          <ScrollView
            style={{ width: 360, flexGrow: 0, borderLeftWidth: 1, borderLeftColor: t.border }}
            contentContainerStyle={{ paddingLeft: 24, paddingBottom: bottom, gap: 16 }}
            keyboardShouldPersistTaps="handled"
          >
            {library ? null : (
              <AddOptionsPanel
                type={input?.contentType === 'comic' ? 'comic' : 'manga'}
                title={input?.title ?? p.title}
                state={options}
              />
            )}
            {actions}
          </ScrollView>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: bottom }}
          keyboardShouldPersistTaps="handled"
        >
          {leftPane}
        </ScrollView>
      )}
      <AdaptiveSheet
        selfScrolling
        open={sheets.firstOpen}
        onClose={() => setOptionsOpen(false)}
        label="Add options"
        title="Add options"
        sub={input ? input.title : undefined}
        tall
        avoidKeyboard
        testID="suwayomi-add-sheet"
      >
        <ScrollView
          style={{ flexShrink: 1 }}
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 20, gap: 16 }}
          keyboardShouldPersistTaps="handled"
        >
          <AddOptionsPanel
            type={input?.contentType === 'comic' ? 'comic' : 'manga'}
            title={input?.title ?? p.title}
            state={options}
          />
          <Button
            testID="suwayomi-add-confirm"
            size="lg"
            label="Add to library"
            loading={busy}
            disabled={busy || input === null || profileMissing || options.profilesLoading}
            onPress={addNow}
          />
        </ScrollView>
      </AdaptiveSheet>
      <GranularitySheet
        open={sheets.secondOpen}
        ownedVolumeFiles={flow.ask?.ownedVolumeFiles ?? 0}
        onChoose={(c) => {
          // The link request owns the screen from here (it pops on success):
          // Add options must not come back over it (iOS would present it
          // just before the pop). Continue opens it again after a failure.
          setOptionsOpen(false);
          flow.choose(c);
        }}
        onCancel={flow.cancel}
      />
    </Screen>
  );
}
