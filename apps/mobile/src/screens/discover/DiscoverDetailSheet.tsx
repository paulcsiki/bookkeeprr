/**
 * Discover result detail (MagicPath "Mobile - Discover" `DetailSheet`, web
 * DiscoverDetailDialog parity): a tall kit Sheet with a blurred-cover hero,
 * count tiles, genres, synopsis, the provider link and cross-link ids, then
 * collapsible Add options (folder, monitoring, track by, quality profile,
 * Add into group, NovelUpdates slug: branched per content type) and the add
 * footer. Titles already in the library show "Open in library".
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Image,
  Linking,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useQuery } from '@tanstack/react-query';
import { useNavigation, type NavigationProp } from '@react-navigation/native';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Plus,
  RotateCcw,
} from 'lucide-react-native';
import {
  Badge,
  Cover,
  Segmented,
  Sheet,
  Spinner,
  TabletSheet,
  TextField,
  TypePill,
  useKitPlatform,
} from '@/components/kit';
import { FORM_SHEET_WIDE, SIDE_SHEET_WIDE } from '@/components/kit/tablet';
import { useTokens } from '@/theme/ThemeProvider';
import { useLayout } from '@/responsive/useLayout';
import { fonts } from '@/theme/typography';
import { useAuth } from '@/auth/AuthContext';
import { serverAssetHeaders } from '@/api/asset';
import { ApiError, createApiClient } from '@/api/client';
import { SeriesDetail } from '@/api/schemas';
import type { Monitoring } from '@/api/add-body';
import { hasDiscoverDetail, useDiscoverDetail } from '@/api/hooks/useDiscoverDetail';
import { useLibraryGroups } from '@/api/hooks/useLibraryGroups';
import { defaultProfileId } from '@/api/hooks/useQualityProfiles';
import type { DiscoverResultItem } from '@/api/hooks/useDiscoverSearch';
import { seriesMetaLine } from '@/features/library/seriesMeta';
import { pickerOptions } from '@/features/library/groups/lib';
import { openSeriesInLibrary } from '@/navigation/openSeriesInLibrary';
import type { AppTabsParamList } from '@/navigation/types';
import { useOnlineGate } from '@/features/system/online';
import { hitCoverUri, metaDetail } from '@/features/discover/HitCard';
import {
  defaultFolderHint,
  hasFolderAndMonitoring,
  initialSlug,
  isValidSlug,
  MONITORING_OPTIONS,
  monitoringLabel,
  providerName,
  resultKey,
} from '@/features/discover/model';
import { seriesOpener, useDiscoverAdd } from '@/features/discover/useDiscoverAdd';
import { SuwayomiDetailBody } from '@/features/discover/suwayomi/SuwayomiDetailBody';
import type { ContentType } from '@/api/schemas';
import { forgetSeriesAdds } from '@/state/discoverAddStore';
import { ClampedSynopsis, CreditsLine, DetailStats, GenreChips, StatusLine } from './detailParts';

/** Tablet sheet content width from which the detail is two columns. */
export const TWO_COLUMN_MIN_WIDTH = 600;

// ---------------------------------------------------------------------------
// Source links and ids (web DiscoverDetailDialog's sourceLinks / ids)
// ---------------------------------------------------------------------------

type SourceLink = { label: string; href: string };

function effectiveSources(
  sources: DiscoverResultItem['sources'],
  mdex?: string | null,
): DiscoverResultItem['sources'] {
  return mdex != null && sources?.mangadex == null ? { ...sources, mangadex: mdex } : sources;
}

export function buildSourceLinks(
  result: Pick<DiscoverResultItem, 'sources' | 'source' | 'sourceId' | 'contentType'>,
  mdex?: string | null,
): SourceLink[] {
  const s = effectiveSources(result.sources, mdex);
  const links: SourceLink[] = [];
  if (s?.anilist != null)
    links.push({ label: 'AniList', href: `https://anilist.co/manga/${s.anilist}` });
  if (s?.mangadex != null)
    links.push({ label: 'MangaDex', href: `https://mangadex.org/title/${s.mangadex}` });
  if (s?.openlibrary != null)
    links.push({ label: 'Open Library', href: `https://openlibrary.org/works/${s.openlibrary}` });
  if (s?.mal != null)
    links.push({ label: 'MyAnimeList', href: `https://myanimelist.net/manga/${s.mal}` });
  if (links.length === 0 && result.source === 'anilist' && /^\d+$/.test(result.sourceId))
    links.push({ label: 'AniList', href: `https://anilist.co/manga/${result.sourceId}` });
  return links;
}

function truncate(v: string): string {
  return v.length > 10 ? `${v.slice(0, 6)}…` : v;
}

export function buildSourceIds(
  sources: DiscoverResultItem['sources'],
  mdex?: string | null,
): string {
  const s = effectiveSources(sources, mdex);
  const parts: string[] = [];
  if (s?.anilist != null) parts.push(`anilist:${s.anilist}`);
  if (s?.mal != null) parts.push(`mal:${s.mal}`);
  if (s?.mangadex != null) parts.push(`mdex:${truncate(s.mangadex)}`);
  if (s?.comicvine != null) parts.push(`comicvine:${s.comicvine}`);
  if (s?.openlibrary != null) parts.push(`olid:${truncate(s.openlibrary)}`);
  if (s?.audnex != null) parts.push(`asin:${truncate(s.audnex)}`);
  return parts.join(' · ');
}

/**
 * Owned summary for a title already in the library, e.g. "12 / 27 vols".
 * Resolves to null only on a 404 (the library copy is gone), so no library
 * link shows. Other failures reject: the link stays usable.
 */
function useLibrarySummary(seriesId: number | null | undefined, enabled: boolean) {
  const { state, signOut } = useAuth();
  return useQuery<string | null>({
    enabled: enabled && seriesId != null && state.status === 'authenticated',
    queryKey: ['series', seriesId, 'discover-summary'],
    queryFn: async () => {
      if (state.status !== 'authenticated') return null;
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      try {
        const raw = await client.get(`/api/series/${seriesId}`);
        return seriesMetaLine(SeriesDetail.parse(raw));
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }
    },
    staleTime: 60_000,
    retry: false,
  });
}

// ---------------------------------------------------------------------------
// Small controls
// ---------------------------------------------------------------------------

function Eyebrow({ children }: { children: string }) {
  const t = useTokens();
  return (
    <Text
      accessibilityRole="header"
      style={{
        fontFamily: fonts.mono.regular,
        fontSize: 11.5,
        letterSpacing: 1.6,
        textTransform: 'uppercase',
        color: t.textMuted,
      }}
    >
      {children}
    </Text>
  );
}

export function OptionField({ label, children }: { label: string; children: ReactNode }) {
  const t = useTokens();
  return (
    <View>
      <Text style={{ fontFamily: fonts.sans.medium, fontSize: 13.5, color: t.text }}>{label}</Text>
      <View style={{ marginTop: 6 }}>{children}</View>
    </View>
  );
}

/** Wrapping single-choice chips (mock `PickRow`). */
export function PickRow<T extends string | number>({
  value,
  options,
  onChange,
  testID,
}: {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (v: T) => void;
  testID: string;
}) {
  const t = useTokens();
  const m3 = useKitPlatform() === 'android';
  return (
    <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={String(o.value)}
            testID={`${testID}-${o.value}`}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            onPress={() => onChange(o.value)}
            style={{
              height: 36,
              paddingHorizontal: 12,
              borderRadius: m3 ? 8 : 18,
              justifyContent: 'center',
              borderWidth: 1,
              borderColor: on ? t.primary : t.border,
              backgroundColor: on ? t.primary : t.elevated,
            }}
          >
            <Text
              style={{
                fontFamily: fonts.sans.medium,
                fontSize: 13.5,
                color: on ? t.primaryFg : t.text,
              }}
            >
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** The cover, blurred and faded into the sheet behind the hero (mock). */
function BlurredBackdrop({ uri, fade }: { uri: string | null; fade: string }) {
  const { state } = useAuth();
  if (!uri) return null;
  const creds = state.status === 'authenticated' ? state.creds : null;
  const headers = creds ? serverAssetHeaders(creds.serverUrl, creds.token, uri) : undefined;
  const source = headers ? { uri, headers } : { uri };
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden' }}
    >
      <Image
        source={source}
        blurRadius={30}
        resizeMode="cover"
        style={{ position: 'absolute', top: -40, left: -40, right: -40, bottom: -40, opacity: 0.3 }}
      />
      <Svg style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
        <Defs>
          <LinearGradient id="dd-fade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={fade} stopOpacity={0} />
            <Stop offset="1" stopColor={fade} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#dd-fade)" />
      </Svg>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Body
// ---------------------------------------------------------------------------

function DetailBody({
  result,
  onClose,
  onOpenSeries,
  bookSeriesId,
}: {
  result: DiscoverResultItem;
  onClose: () => void;
  onOpenSeries: ((seriesId: number) => void) | undefined;
  /** The collection this add joins (ebook / audiobook only). */
  bookSeriesId?: number | undefined;
}) {
  const t = useTokens();
  const android = useKitPlatform() === 'android';
  const tablet = useLayout().isTablet;
  // Tablet sheet: two columns once the panel's content is wide enough.
  const win = useWindowDimensions();
  const [measuredPanel, setPanelWidth] = useState<number | null>(null);
  const panelWidth =
    measuredPanel ??
    (android ? Math.min(SIDE_SHEET_WIDE, win.width - 56) : Math.min(FORM_SHEET_WIDE, win.width)) -
      48;
  const twoColumns = panelWidth >= TWO_COLUMN_MIN_WIDTH;
  const nav = useNavigation();
  const { gate } = useOnlineGate();
  const { add, stateOf, errorOf, seriesIdOf, profiles, profilesLoading } = useDiscoverAdd();
  const groupsQ = useLibraryGroups();
  const detailQ = useDiscoverDetail(result, true);
  const detail = detailQ.data;
  const addState = stateOf(result);
  const addError = errorOf(result);
  // The series this result is in: the server's id, else the one a local add created.
  const libSeriesId = result.inLibSeriesId ?? seriesIdOf(result);
  const summaryQ = useLibrarySummary(libSeriesId, addState === 'added');
  // In library only while we know which series and it still exists (a 404
  // summary means it was deleted); otherwise offer Add again.
  const inLib = addState === 'added' && libSeriesId != null && summaryQ.data !== null;
  const state = addState === 'added' && !inLib ? 'idle' : addState;
  useEffect(() => {
    if (summaryQ.data === null && libSeriesId != null) forgetSeriesAdds(libSeriesId);
  }, [summaryQ.data, libSeriesId]);
  const type = result.contentType;

  // Add options (reset per result: the body is keyed by result).
  const [open, setOpen] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  // Expanding the options brings them into view (they open below the fold).
  useEffect(() => {
    if (!open) return undefined;
    const h = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 60);
    return () => clearTimeout(h);
  }, [open]);
  const [folder, setFolder] = useState('');
  // All, like the web sheets: "Future only" on a finished series is switched
  // to None after the add, so nothing would ever be grabbed.
  const [monitoring, setMonitoring] = useState<Monitoring>('all');
  const [granularity, setGranularity] = useState<'volume' | 'chapter'>('volume');
  const [profileId, setProfileId] = useState<number | undefined>(undefined);
  const [groupId, setGroupId] = useState<number | null>(null);
  const [slug, setSlug] = useState(initialSlug(result.sourceId, result.sources));
  useEffect(() => {
    if (profileId === undefined && profiles.length > 0) setProfileId(defaultProfileId(profiles));
  }, [profiles, profileId]);
  const slugBad = type === 'novel' && !isValidSlug(slug);

  const mdex = detail?.mangadexId ?? null;
  const links = useMemo(() => buildSourceLinks(result, mdex), [result, mdex]);
  const ids = useMemo(() => buildSourceIds(result.sources, mdex), [result.sources, mdex]);
  const description = detail?.description
    ? detail.description.replace(/<[^>]*>/g, '').trim()
    : null;

  const openLib = () => {
    if (libSeriesId == null) return;
    onClose();
    if (onOpenSeries) {
      onOpenSeries(libSeriesId);
      return;
    }
    const tabNav = nav.getParent<NavigationProp<AppTabsParamList>>();
    if (tabNav) openSeriesInLibrary(tabNav, libSeriesId);
  };

  const profileName = profiles.find((p) => p.id === profileId)?.name ?? 'Default profile';
  const groupOptions = useMemo(
    () =>
      pickerOptions(groupsQ.data?.groups ?? []).map((o) => ({
        value: o.id ?? 0,
        label:
          o.id === null
            ? 'Library root'
            : (groupsQ.data?.groups.find((g) => g.id === o.id)?.path ?? o.name),
      })),
    [groupsQ.data],
  );
  const summary = [
    hasFolderAndMonitoring(type) ? folder.trim() || 'Default folder' : null,
    hasFolderAndMonitoring(type) ? `monitor ${monitoringLabel(monitoring).toLowerCase()}` : null,
    profileName,
  ]
    .filter(Boolean)
    .join(' · ');

  const doAdd = gate(() => {
    void add(result, {
      profileId,
      groupId,
      options: {
        ...(hasFolderAndMonitoring(type) ? { rootPath: folder, monitoring } : {}),
        ...(type === 'manga' ? { granularity } : {}),
        ...(type === 'novel' ? { novelUpdatesSlug: slug } : {}),
        ...(bookSeriesId != null ? { bookSeriesId } : {}),
      },
    }).then((ok) => {
      if (ok) onClose();
    });
  });

  const coverUri = hitCoverUri(result);
  const meta = [result.year, detail?.status?.replace(/_/g, ' '), metaDetail(result)]
    .filter((x) => x != null && x !== '')
    .join(' · ');

  const optionFields = (
    <>
      {hasFolderAndMonitoring(type) ? (
        <TextField
          testID="discover-add-folder"
          label="Folder"
          value={folder}
          onChangeText={setFolder}
          placeholder={defaultFolderHint(type, result.title)}
          helper="Leave empty to use your media folder."
          autoCapitalize="none"
          autoCorrect={false}
        />
      ) : null}
      {hasFolderAndMonitoring(type) ? (
        <OptionField label="Monitoring">
          <PickRow
            testID="discover-monitor"
            value={monitoring}
            options={MONITORING_OPTIONS}
            onChange={setMonitoring}
          />
        </OptionField>
      ) : null}
      {type === 'manga' ? (
        <OptionField label="Track by">
          <Segmented
            testID="discover-track"
            size="sm"
            label="Track by"
            value={granularity}
            onChange={setGranularity}
            options={[
              { value: 'volume', label: 'Volumes' },
              { value: 'chapter', label: 'Chapters' },
            ]}
          />
        </OptionField>
      ) : null}
      {profiles.length > 0 && profileId !== undefined ? (
        <OptionField label="Quality profile">
          <PickRow
            testID="discover-profile"
            value={profileId}
            options={profiles.map((p) => ({ value: p.id, label: p.name }))}
            onChange={setProfileId}
          />
        </OptionField>
      ) : null}
      <OptionField label="Add into">
        <PickRow
          testID="discover-group"
          value={groupId ?? 0}
          options={groupOptions.length > 0 ? groupOptions : [{ value: 0, label: 'Library root' }]}
          onChange={(v) => setGroupId(v === 0 ? null : v)}
        />
      </OptionField>
      {type === 'novel' ? (
        <TextField
          testID="discover-nu-slug"
          label="NovelUpdates slug"
          value={slug}
          onChangeText={setSlug}
          placeholder="e.g. spice-and-wolf"
          autoCapitalize="none"
          autoCorrect={false}
          {...(slugBad
            ? { error: 'Lowercase letters, numbers and hyphens only.' }
            : { helper: 'Optional. Used to find new volumes.' })}
        />
      ) : null}
    </>
  );
  const heroRow = (
    <View style={{ flexDirection: 'row', gap: 16 }}>
      <View style={{ width: tablet ? 120 : 108 }}>
        <Cover uri={coverUri} title={result.title} type={type} radius={12} />
      </View>
      <View style={{ flex: 1, minWidth: 0, justifyContent: 'flex-end', gap: 4 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
          <TypePill type={type} size="xs" />
          {inLib ? (
            <Badge tone="ok" icon={CheckCircle2} testID="discover-detail-inlib-pill">
              In library
            </Badge>
          ) : null}
        </View>
        <Text
          numberOfLines={3}
          style={{
            marginTop: 2,
            fontFamily: fonts.display.semibold,
            fontSize: tablet ? 24 : 21,
            lineHeight: tablet ? 28 : 25,
            color: t.text,
          }}
        >
          {result.title}
        </Text>
        <CreditsLine
          contentType={type}
          staff={detail?.staff}
          author={result.author}
          narrators={detail?.narrators}
        />
        {meta ? (
          <Text
            testID="detail-status"
            style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted }}
          >
            {meta}
          </Text>
        ) : (
          <StatusLine year={result.year} status={detail?.status} />
        )}
        {inLib && summaryQ.data ? (
          <Text
            testID="discover-detail-owned-summary"
            style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted }}
          >
            {summaryQ.data}
          </Text>
        ) : null}
      </View>
    </View>
  );
  const infoBlocks = (
    <>
      <DetailStats contentType={type} detail={detail ?? {}} />
      <GenreChips genres={detail?.genres ?? []} />
      {!hasDiscoverDetail(result.source) ? (
        <Text
          testID="discover-detail-unavailable"
          style={{ marginTop: 8, fontFamily: fonts.sans.regular, fontSize: 13, color: t.textMuted }}
        >
          Details unavailable for this source.
        </Text>
      ) : description ? (
        <View style={{ marginTop: 8 }}>
          <Eyebrow>Synopsis</Eyebrow>
          <View style={{ marginTop: 8 }}>
            <ClampedSynopsis text={description} />
          </View>
        </View>
      ) : detailQ.isLoading ? (
        <View style={{ marginTop: 8, gap: 8 }}>
          {[0.75, 1, 0.83].map((w) => (
            <View
              key={w}
              style={{
                height: 11,
                borderRadius: 6,
                backgroundColor: t.elevated2,
                width: `${Math.round(w * 100)}%`,
              }}
            />
          ))}
        </View>
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        {links.map((l) => (
          <Pressable
            key={l.label}
            accessibilityRole="link"
            accessibilityLabel={`Open on ${l.label}`}
            onPress={() => void Linking.openURL(l.href)}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              height: 36,
              paddingHorizontal: 12,
              borderRadius: 18,
              borderWidth: 1,
              borderColor: t.border,
              backgroundColor: t.elevated,
            }}
          >
            <Text style={{ fontFamily: fonts.sans.medium, fontSize: 13.5, color: t.text }}>
              {l.label}
            </Text>
            <ExternalLink size={14} color={t.textMuted} />
          </Pressable>
        ))}
        {links.length === 0 && result.source ? (
          <Text style={{ fontFamily: fonts.sans.medium, fontSize: 13.5, color: t.textMuted }}>
            {`From ${providerName(result.source)}`}
          </Text>
        ) : null}
        {ids ? (
          <Text
            numberOfLines={1}
            style={{
              flexShrink: 1,
              fontFamily: fonts.mono.regular,
              fontSize: 11,
              color: t.textMuted,
            }}
          >
            {ids}
          </Text>
        ) : null}
      </View>
    </>
  );
  const errorBlock =
    state === 'error' && addError ? (
      <View
        testID="discover-add-error"
        accessibilityRole="alert"
        style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}
      >
        <AlertTriangle size={16} color={t.err} />
        <Text style={{ flex: 1, fontFamily: fonts.sans.regular, fontSize: 13.5, color: t.err }}>
          {addError === 'No quality profile set up yet.'
            ? `${addError} Add one in the web app under Settings.`
            : addError}
        </Text>
      </View>
    ) : null;
  const footerContent = (
    <>
      <Text
        style={{
          marginBottom: 8,
          textAlign: 'center',
          fontFamily: fonts.sans.regular,
          fontSize: 12.5,
          color: t.textMuted,
        }}
      >
        {inLib ? 'Already in your library.' : 'Uses your defaults unless you change them above.'}
      </Text>
      {inLib ? (
        <FooterButton
          testID="btn-open-in-library"
          label="Open in library"
          trailing={<ChevronRight size={18} color={t.text} />}
          variant="secondary"
          onPress={openLib}
        />
      ) : (
        <FooterButton
          testID="discover-detail-add"
          label={state === 'adding' ? 'Adding' : state === 'error' ? 'Try again' : 'Add to library'}
          leading={
            state === 'adding' ? (
              <Spinner color={t.primaryFg} />
            ) : state === 'error' ? (
              <RotateCcw size={18} color={t.primaryFg} />
            ) : (
              <Plus size={18} color={t.primaryFg} />
            )
          }
          disabled={state === 'adding' || slugBad || profilesLoading}
          onPress={doAdd}
        />
      )}
    </>
  );

  if (tablet) {
    // Tablet sheet: the sheet itself scrolls. Two columns where the panel is
    // wide enough (iPad form sheet): identity + synopsis leading, the add
    // options (always open) and the add button trailing. Narrower panels
    // stack them.
    return (
      <View onLayout={(e) => setPanelWidth(e.nativeEvent.layout.width)}>
        <View style={{ flexDirection: twoColumns ? 'row' : 'column', gap: 24 }}>
          <View style={{ flex: twoColumns ? 1 : undefined, minWidth: 0, gap: 12 }}>
            {heroRow}
            {infoBlocks}
          </View>
          <View
            testID="discover-detail-aside"
            style={{
              width: twoColumns ? 280 : undefined,
              gap: 16,
              ...(twoColumns
                ? { borderLeftWidth: 1, borderLeftColor: t.border, paddingLeft: 24 }
                : { borderTopWidth: 1, borderTopColor: t.border, paddingTop: 16 }),
            }}
          >
            {inLib ? null : (
              <>
                <Eyebrow>Add options</Eyebrow>
                {optionFields}
              </>
            )}
            {errorBlock}
            {footerContent}
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={{ flexShrink: 1 }}>
      <ScrollView
        ref={scrollRef}
        style={{ flexShrink: 1 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={{ paddingHorizontal: 20, paddingTop: 4, paddingBottom: 16 }}>
          <BlurredBackdrop uri={coverUri} fade={android ? t.elevated : t.surface} />
          {heroRow}
        </View>

        <View style={{ paddingHorizontal: 20, paddingBottom: 20, gap: 12 }}>
          {infoBlocks}
          {!inLib ? (
            <View
              style={{
                marginTop: 8,
                borderRadius: 16,
                borderWidth: 1,
                borderColor: t.border,
                backgroundColor: t.elevated,
                overflow: 'hidden',
              }}
            >
              <Pressable
                testID="discover-add-options"
                accessibilityRole="button"
                accessibilityState={{ expanded: open }}
                onPress={() => setOpen((v) => !v)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }}
              >
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 15, color: t.text }}>
                    Add options
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{
                      marginTop: 2,
                      fontFamily: fonts.mono.regular,
                      fontSize: 11.5,
                      color: t.textMuted,
                    }}
                  >
                    {open ? 'Applied when you press Add' : summary}
                  </Text>
                </View>
                <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
                  <ChevronDown size={16} color={t.textMuted} />
                </View>
              </Pressable>
              {open ? (
                <View
                  style={{
                    gap: 16,
                    padding: 14,
                    borderTopWidth: 1,
                    borderTopColor: t.border,
                  }}
                >
                  {optionFields}
                </View>
              ) : null}
            </View>
          ) : null}

          {errorBlock}
        </View>
      </ScrollView>

      <View
        style={{
          paddingHorizontal: 20,
          paddingTop: 12,
          borderTopWidth: 1,
          borderTopColor: t.border,
        }}
      >
        {footerContent}
      </View>
    </View>
  );
}

function FooterButton({
  label,
  onPress,
  disabled,
  leading,
  trailing,
  variant = 'primary',
  testID,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean | undefined;
  leading?: ReactNode | undefined;
  trailing?: ReactNode | undefined;
  variant?: 'primary' | 'secondary' | undefined;
  testID: string;
}) {
  const t = useTokens();
  const primary = variant === 'primary';
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        height: 52,
        borderRadius: 16,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        opacity: disabled ? 0.5 : pressed ? 0.9 : 1,
        backgroundColor: primary ? t.primary : t.elevated,
        borderWidth: primary ? 0 : 1,
        borderColor: t.border,
      })}
    >
      {leading}
      <Text
        style={{
          fontFamily: fonts.sans.semibold,
          fontSize: 16,
          color: primary ? t.primaryFg : t.text,
        }}
      >
        {label}
      </Text>
      {trailing}
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
// Sheet
// ---------------------------------------------------------------------------

/**
 * Open while `result` is set. The last result stays rendered while the sheet
 * animates closed. `onOpenSeries` overrides "Open in library" (the Search
 * screen leaves the root stack first); by default it opens the series in the
 * Library tab.
 */
export function DiscoverDetailSheet({
  result,
  onClose,
  onOpenSeries,
  type,
  bookSeriesId,
  joinType,
}: {
  result: DiscoverResultItem | null;
  onClose: () => void;
  onOpenSeries?: ((seriesId: number) => void) | undefined;
  /** The Discover type the result was found under (Suwayomi results are typed manga). */
  type?: ContentType | 'all' | undefined;
  /** A collection adds join, for results of `joinType` (a collection's missing-book search). */
  bookSeriesId?: number | undefined;
  joinType?: ContentType | undefined;
}) {
  const [shown, setShown] = useState<DiscoverResultItem | null>(result);
  useEffect(() => {
    if (result) setShown(result);
  }, [result]);
  const current = result ?? shown;
  const tablet = useLayout().isTablet;
  const nav = useNavigation();
  const openSeries = (id: number) => {
    if (onOpenSeries) onOpenSeries(id);
    else seriesOpener(nav)?.(String(id));
  };
  const body =
    current && current.source === 'suwayomi' && current.suwayomi ? (
      <SuwayomiDetailBody
        key={resultKey(current)}
        result={current}
        type={type === 'comic' ? 'comic' : 'manga'}
        onClose={onClose}
        onOpenSeries={openSeries}
      />
    ) : current ? (
      <DetailBody
        key={resultKey(current)}
        result={current}
        onClose={onClose}
        onOpenSeries={onOpenSeries}
        bookSeriesId={
          bookSeriesId != null && current.contentType === joinType ? bookSeriesId : undefined
        }
      />
    ) : null;
  if (tablet) {
    // iPad form sheet / M3 side sheet, wide; the sheet scrolls, the body lays
    // itself out in two columns where there is room.
    return (
      <TabletSheet
        open={result !== null}
        onClose={onClose}
        label="Title details"
        title={current?.title ?? 'Title'}
        wide
        avoidKeyboard
        testID="discover-detail-sheet"
      >
        {body}
      </TabletSheet>
    );
  }
  return (
    <Sheet
      selfScrolling
      open={result !== null}
      onClose={onClose}
      label="Title details"
      tall
      avoidKeyboard
      testID="discover-detail-sheet"
    >
      {body}
    </Sheet>
  );
}
