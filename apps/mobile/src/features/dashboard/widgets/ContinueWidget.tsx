import { useCallback, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Download,
  Headphones,
  Trash2,
} from 'lucide-react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { continuePositionLabel, toContentTypeKey } from '@bookkeeprr/logic';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { withAlpha } from '@/theme/color';
import {
  Button,
  Card,
  CardHeader,
  Cover,
  EmptyState,
  Eyebrow,
  ProgressBar,
  SeeAll,
  Sheet,
  SheetHeader,
  Spinner,
  TypePill,
  useDeviceNoun,
} from '@/components/kit';
import { useAuth } from '@/auth/AuthContext';
import { resolveAssetUri, serverAssetHeaders } from '@/api/asset';
import { useResetReadingProgress } from '@/api/hooks/useResetReadingProgress';
import { downloadReadable, useReaderDownloads } from '@/state/readerDownloadsStore';
import { settleDownloads } from '@/features/downloads/offlineSupport';
import { useOnlineGate } from '@/features/system/online';
import { offlineReaderParams } from '@/features/system/offlineContent';
import { useContinueReading } from '@/api/hooks/useContinueReading';
import type { HomeStackParamList } from '@/navigation/types';
import type { ContinueReadingItem } from '@/api/schemas';
import { relativeAgo, toContentType } from '../model';
import { HERO_ROW_MIN_WIDTH, useWidgetPanel } from './panel';

/** Hero + shelf cap. */
export const CONTINUE_MAX = 8;

/** In-progress rows only: finished (or read to the end) titles leave the list. */
export function inProgress(items: readonly ContinueReadingItem[]): ContinueReadingItem[] {
  return items.filter((i) => !i.finished && i.position < 0.999);
}

/** The remove sheet's body, naming the unit whose progress resets per content type. */
function removeCopy(item: ContinueReadingItem | null): string {
  const title = item?.title ?? 'this title';
  const ct = item ? toContentType(item.contentType) : 'manga';
  const reset =
    ct === 'audio'
      ? 'your listening progress for that audiobook'
      : `your progress for that ${ct === 'comic' ? 'issue' : ct === 'ebook' ? 'book' : 'volume'}`;
  return `This drops "${title}" from Continue reading and resets ${reset}. You can start it again any time.`;
}

function pctOf(item: ContinueReadingItem): number {
  return Math.round(Math.min(Math.max(item.position, 0), 1) * 100);
}

function positionOf(item: ContinueReadingItem): string | null {
  return continuePositionLabel({
    contentType: toContentTypeKey(item.contentType),
    volumeNumber: item.volumeNumber ?? null,
    volumeTitle: item.volumeTitle ?? null,
  });
}

/** `updatedAt` arrives as an ISO string or epoch (seconds or ms). */
function lastReadOf(item: ContinueReadingItem, now: number): string | null {
  const u = item.updatedAt;
  const at = typeof u === 'number' ? (u < 1e12 ? u * 1000 : u) : u;
  return relativeAgo(at, now);
}

/**
 * Continue reading (mock `ContinueW`): a hero card for the most recent title
 * (blurred cover backdrop, cover, "Up next", type pill, title, position + last
 * read, progress, Resume / download / Series) and an "Also in progress" shelf.
 * Long-press any card to remove it (resets that progress). Keeps the testIDs
 * the reader flows use: `continue-reading-rail`, `continue-card-<id>`,
 * `continue-download-<id>` and the remove sheet's.
 */
export function ContinueWidget({
  items,
  onOpen,
  onOpenSeries,
  onSeeAll,
  onDiscover,
  now = Date.now(),
}: {
  /** The Continue-Reading list, newest first; undefined while unknown (loading / paused offline). */
  items: readonly ContinueReadingItem[] | undefined;
  onOpen: (item: ContinueReadingItem) => void;
  onOpenSeries: (seriesId: number) => void;
  onSeeAll: () => void;
  onDiscover: () => void;
  now?: number;
}) {
  const t = useTokens();
  const device = useDeviceNoun();
  // Tablet: the hero and the shelf share one card, side by side once the
  // container is wide enough (stacked below that).
  const panel = useWidgetPanel();
  const tablet = panel.tablet;
  const row = tablet && (panel.width ?? 0) >= HERO_ROW_MIN_WIDTH;
  const { state } = useAuth();
  const token = state.status === 'authenticated' ? state.creds.token : '';
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';
  const downloads = useReaderDownloads((s) => s.downloads);
  const reset = useResetReadingProgress();
  const { gate } = useOnlineGate();
  // The card a long-press asked to remove. Kept after close so the sheet's
  // copy does not change while it animates away.
  const [confirming, setConfirmingItem] = useState<ContinueReadingItem | null>(null);
  const [removeOpen, setRemoveOpen] = useState(false);
  const setConfirming = (item: ContinueReadingItem | null): void => {
    if (item) setConfirmingItem(item);
    setRemoveOpen(item !== null);
  };

  if (items === undefined) return null;
  const list = inProgress(items).slice(0, CONTINUE_MAX);
  if (list.length === 0) {
    return (
      <Card testID="home-continue-empty">
        <CardHeader icon={BookOpen} title="Continue reading" />
        <EmptyState
          icon={BookOpen}
          title="Nothing in progress"
          body="Open anything in your library and it waits here, at the exact page or minute."
          actionLabel="Find something in Discover"
          onAction={onDiscover}
          actionTestID="home-continue-discover"
        />
      </Card>
    );
  }

  const [hero, ...rest] = list as [ContinueReadingItem, ...ContinueReadingItem[]];
  const heroType = toContentType(hero.contentType);
  const heroAudio = heroType === 'audio';
  const heroCover = resolveAssetUri(serverUrl, hero.coverUrl);
  const heroHeaders = heroCover ? serverAssetHeaders(serverUrl, token, heroCover) : undefined;
  const heroPct = pctOf(hero);
  const heroMeta = [positionOf(hero), lastReadOf(hero, now)].filter(Boolean).join(' · ');
  const dl = downloads[hero.readableKey];
  const triggerDownload = (): void =>
    void settleDownloads([
      downloadReadable(hero.readableKey, {
        title: hero.title ?? '',
        contentType: heroType,
        coverUrl: heroCover,
        serverUrl,
        token,
      }),
    ]);

  const squareBtn = {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: t.border,
    backgroundColor: t.elevated,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  };
  let downloadButton;
  if (dl?.state === 'done') {
    downloadButton = (
      <View
        testID={`continue-offline-${hero.id}`}
        accessibilityLabel={`Downloaded to ${device}`}
        style={squareBtn}
      >
        <CheckCircle2 size={18} color={t.ok} strokeWidth={2.2} />
      </View>
    );
  } else if (dl?.state === 'downloading' || dl?.state === 'queued') {
    downloadButton = (
      <View
        testID={`continue-downloading-${hero.id}`}
        accessibilityLabel={
          dl.state === 'queued' ? 'Download queued' : `Downloading, ${dl.pct ?? 0}%`
        }
        style={[squareBtn, { gap: 1 }]}
      >
        <Spinner size="sm" color={t.primary} />
        {dl.state === 'downloading' ? (
          <Text style={{ fontFamily: fonts.mono.medium, fontSize: 9, color: t.primary }}>
            {`${dl.pct ?? 0}%`}
          </Text>
        ) : null}
      </View>
    );
  } else if (dl?.state === 'error') {
    downloadButton = (
      <Pressable
        testID={`continue-download-retry-${hero.id}`}
        accessibilityRole="button"
        accessibilityLabel="Retry download"
        onPress={gate(triggerDownload)}
        style={({ pressed }) => [squareBtn, pressed && { backgroundColor: t.hover }]}
      >
        <AlertCircle size={18} color={t.err} strokeWidth={2} />
      </Pressable>
    );
  } else {
    downloadButton = (
      <Pressable
        testID={`continue-download-${hero.id}`}
        accessibilityRole="button"
        accessibilityLabel="Download for offline"
        onPress={gate(triggerDownload)}
        style={({ pressed }) => [squareBtn, pressed && { backgroundColor: t.hover }]}
      >
        <Download size={18} color={t.text} strokeWidth={1.9} />
      </Pressable>
    );
  }

  const restBlock =
    rest.length > 0 ? (
      <View
        testID={tablet ? 'home-continue-rest' : undefined}
        style={
          tablet
            ? row
              ? {
                  width: '44%',
                  flexShrink: 0,
                  borderLeftWidth: 1,
                  borderLeftColor: t.border,
                  padding: 20,
                }
              : { borderTopWidth: 1, borderTopColor: t.border, padding: 20 }
            : { marginTop: 16 }
        }
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 2 }}>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Eyebrow>Also in progress</Eyebrow>
            <View
              style={{
                borderRadius: 999,
                backgroundColor: t.elevated2,
                paddingHorizontal: 6,
                paddingVertical: 1,
              }}
            >
              <Text style={[text.eyebrow, { fontSize: 10.5, color: t.text }]}>{rest.length}</Text>
            </View>
          </View>
          <SeeAll testID="home-continue-see-all" onPress={onSeeAll} />
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={tablet ? { marginTop: 8 } : { marginHorizontal: -20, marginTop: 4 }}
          contentContainerStyle={
            tablet
              ? { gap: 12, paddingBottom: 4 }
              : { gap: 12, paddingHorizontal: 20, paddingBottom: 4 }
          }
        >
          {rest.map((it) => {
            const type = toContentType(it.contentType);
            const pct = pctOf(it);
            const pos = positionOf(it);
            const done = downloads[it.readableKey]?.state === 'done';
            return (
              <Pressable
                key={it.id}
                testID={`continue-card-${it.id}`}
                accessibilityRole="button"
                accessibilityLabel={`Resume ${it.title ?? 'reading'}`}
                onPress={() => onOpen(it)}
                onLongPress={() => setConfirming(it)}
                delayLongPress={350}
                style={({ pressed }) => ({ width: tablet ? 116 : 112, opacity: pressed ? 0.8 : 1 })}
              >
                <Cover
                  uri={resolveAssetUri(serverUrl, it.coverUrl)}
                  title={it.title ?? undefined}
                  type={type}
                >
                  <View style={{ position: 'absolute', top: 6, left: 6 }}>
                    <TypePill type={type} size="xs" />
                  </View>
                  {done ? (
                    <View
                      testID={`continue-offline-${it.id}`}
                      style={{
                        position: 'absolute',
                        top: 6,
                        right: 6,
                        width: 20,
                        height: 20,
                        borderRadius: 10,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: t.bg,
                      }}
                    >
                      <CheckCircle2 size={12} color={t.ok} strokeWidth={2.2} />
                    </View>
                  ) : null}
                  <View
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      bottom: 0,
                      height: 4,
                      backgroundColor: withAlpha(t.coverBase, 0.4),
                    }}
                  >
                    <View style={{ height: 4, width: `${pct}%`, backgroundColor: t.primary }} />
                  </View>
                </Cover>
                <Text
                  numberOfLines={1}
                  style={{
                    marginTop: 6,
                    fontFamily: fonts.sans.medium,
                    fontSize: 13.5,
                    color: t.text,
                  }}
                >
                  {it.title ?? 'Untitled'}
                </Text>
                <Text
                  testID={`continue-position-${it.id}`}
                  numberOfLines={1}
                  style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted }}
                >
                  {pos ? `${pos} · ${pct}%` : `${pct}%`}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
    ) : null;

  return (
    <View testID="continue-reading-rail" accessibilityLabel="Continue reading">
      <View
        style={{
          borderRadius: 22,
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: t.surface,
          overflow: 'hidden',
          ...(row ? { flexDirection: 'row' as const } : null),
        }}
      >
        {/* overflow hidden: the backdrop below is scaled 1.25x and would otherwise bleed
            into the sibling rail on tablet (a frosted band over the first cover). */}
        <View style={{ flex: row ? 1 : undefined, minWidth: 0, overflow: 'hidden' }}>
          {/* Blurred cover backdrop under a card-coloured fade (mock hero). */}
          {heroCover ? (
            <Image
              testID="home-continue-backdrop"
              source={heroHeaders ? { uri: heroCover, headers: heroHeaders } : { uri: heroCover }}
              blurRadius={40}
              resizeMode="cover"
              style={[StyleSheet.absoluteFill, { opacity: 0.3, transform: [{ scale: 1.25 }] }]}
            />
          ) : null}
          <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" pointerEvents="none">
            <Defs>
              <LinearGradient id="heroFade" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor={t.surface} stopOpacity={1} />
                <Stop offset="0.5" stopColor={t.surface} stopOpacity={0.9} />
                <Stop offset="1" stopColor={t.surface} stopOpacity={0.7} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill="url(#heroFade)" />
          </Svg>

          <Pressable
            testID={`continue-card-${hero.id}`}
            accessibilityRole="button"
            accessibilityLabel={`Resume ${hero.title ?? 'reading'}`}
            onPress={() => onOpen(hero)}
            onLongPress={() => setConfirming(hero)}
            delayLongPress={350}
            style={{ flexDirection: 'row', gap: tablet ? 20 : 16, padding: tablet ? 20 : 16 }}
          >
            <View
              style={{
                width: tablet ? 136 : 104,
                shadowColor: t.coverBase,
                shadowOpacity: 0.4,
                shadowRadius: 12,
                shadowOffset: { width: 0, height: 8 },
                elevation: 6,
              }}
            >
              <Cover uri={heroCover} title={hero.title ?? undefined} type={heroType} radius={10} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Eyebrow color={t.primary}>Up next</Eyebrow>
              <View style={{ marginTop: 6, flexDirection: 'row' }}>
                <TypePill type={heroType} size="xs" />
              </View>
              <Text
                numberOfLines={2}
                style={{
                  marginTop: 6,
                  fontFamily: fonts.display.semibold,
                  fontSize: tablet ? 24 : 19,
                  lineHeight: tablet ? 28 : 23,
                  color: t.text,
                }}
              >
                {hero.title ?? 'Untitled'}
              </Text>
              {heroMeta ? (
                <Text
                  testID={`continue-position-${hero.id}`}
                  numberOfLines={1}
                  style={[text.mono, { marginTop: 4, color: t.textMuted }]}
                >
                  {heroMeta}
                </Text>
              ) : null}
              <View style={{ marginTop: 'auto', paddingTop: 12 }}>
                <View
                  style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6 }}
                >
                  <Text
                    style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted }}
                  >
                    Progress
                  </Text>
                  <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.text }}>
                    {`${heroPct}%`}
                  </Text>
                </View>
                <ProgressBar pct={heroPct} testID="home-continue-progress" />
              </View>
            </View>
          </Pressable>

          <View
            style={{
              flexDirection: 'row',
              gap: 8,
              paddingHorizontal: tablet ? 20 : 16,
              paddingBottom: tablet ? 20 : 16,
            }}
          >
            <Button
              testID="home-continue-resume"
              label={heroAudio ? 'Resume listening' : 'Resume reading'}
              icon={heroAudio ? Headphones : BookOpen}
              size="sm"
              onPress={() => onOpen(hero)}
              style={{ flex: 1, height: 44 }}
            />
            {downloadButton}
            <Button
              testID="home-continue-series"
              label="Series"
              variant="secondary"
              size="sm"
              onPress={() => onOpenSeries(hero.seriesId)}
              style={{ height: 44 }}
            />
          </View>
        </View>
        {tablet ? restBlock : null}
      </View>

      {tablet ? null : restBlock}

      <Sheet
        open={removeOpen}
        onClose={() => setConfirming(null)}
        label="Remove from Continue reading"
        testID="continue-remove-sheet"
      >
        <SheetHeader title="Remove from Continue reading?" onClose={() => setConfirming(null)} />
        <View style={{ paddingHorizontal: 20, paddingBottom: 8, gap: 14 }}>
          <Text style={[text.bodySm, { fontSize: 14, lineHeight: 20, color: t.textMuted }]}>
            {removeCopy(confirming)}
          </Text>
          <Button
            testID="continue-remove-confirm"
            label="Remove & reset progress"
            variant="danger"
            icon={Trash2}
            loading={reset.isPending}
            onPress={() => {
              if (confirming)
                reset.mutate(confirming.readableKey, { onSettled: () => setConfirming(null) });
            }}
          />
          <Button
            testID="continue-remove-cancel"
            label="Cancel"
            variant="ghost"
            onPress={() => setConfirming(null)}
          />
        </View>
      </Sheet>
    </View>
  );
}

/**
 * The Home's Continue reading section: the list from `useContinueReading()`
 * (refetched whenever Home regains focus, e.g. back from the reader) with the
 * cards opening the Reader on the Home stack.
 */
export function ContinueReadingSection({
  onOpenSeries,
  onSeeAll,
  onDiscover,
}: {
  onOpenSeries: (seriesId: number) => void;
  onSeeAll: () => void;
  onDiscover: () => void;
}) {
  const navigation = useNavigation<NativeStackNavigationProp<HomeStackParamList>>();
  const { data, refetch } = useContinueReading();
  // React Native has no window-focus refetch: without this a just-finished
  // book lingers after returning from the reader.
  useFocusEffect(
    useCallback(() => {
      void refetch();
    }, [refetch]),
  );
  return (
    <ContinueWidget
      items={data?.items}
      onOpen={(item) =>
        navigation.navigate('Reader', {
          ...offlineReaderParams(item.readableKey),
          coverUrl: item.coverUrl,
          title: item.title ?? undefined,
          contentType: item.contentType,
        })
      }
      onOpenSeries={onOpenSeries}
      onSeeAll={onSeeAll}
      onDiscover={onDiscover}
    />
  );
}
