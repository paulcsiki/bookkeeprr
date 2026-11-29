import { useState } from 'react';
import { ActivityIndicator, Clipboard, Pressable, Text, View } from 'react-native';
import {
  AlertTriangle,
  BookCopy,
  ChevronRight,
  Copy,
  FileText,
  Folder,
  Link2,
  Sparkles,
} from 'lucide-react-native';
import { Badge, Cover, Section, toast } from '@/components/kit';
import type { BookSeriesSummaryType, SeriesDetail, Volume } from '@/api/schemas';
import {
  useSeriesToc,
  useSuwayomiAction,
  useSuwayomiLink,
  useUpdateSeries,
} from '@/api/hooks/useSeriesDetail';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { hueFromString } from '@/theme/color';
import { detailFacts, granularityOf, isSingleItem, unitsFor, volumeState } from './model';
import { Hint, Panel, SoftButton } from './parts';

/**
 * Overview tab (mock `Overview`): About, Your progress, Contents (ebook TOC),
 * Part of a collection, Suwayomi (admin, manga/comic, configured) and Details.
 */
export function OverviewTab({
  s,
  admin,
  collection,
  onOpenCollection,
  onOpenToc,
}: {
  s: SeriesDetail;
  admin: boolean;
  collection: { summary: BookSeriesSummaryType; position: number | null; total: number } | null;
  onOpenCollection: () => void;
  onOpenToc: (fileId: number) => void;
}) {
  const t = useTokens();
  const [more, setMore] = useState(false);
  const single = isSingleItem(s);
  const volumeSeries = !single && granularityOf(s) === 'volume' && s.volumesList.length > 0;
  const toc = useSeriesToc(s.id, s.contentType === 'ebook' && (s.files?.count ?? s.downloaded) > 0);
  const tocEntries = toc.data?.entries ?? [];
  const suwaEligible =
    admin &&
    s.suwayomiConfigured === true &&
    (s.contentType === 'manga' || s.contentType === 'comic');

  return (
    <View testID="series-tab-overview" style={{ paddingHorizontal: 20 }}>
      <Section title="About">
        {s.description ? (
          <>
            <Text
              numberOfLines={more ? undefined : 4}
              style={{
                fontFamily: fonts.sans.regular,
                fontSize: 15,
                lineHeight: 23,
                color: t.text,
              }}
            >
              {s.description}
            </Text>
            <Pressable
              testID="btn-synopsis-more"
              accessibilityRole="button"
              onPress={() => setMore(!more)}
              style={{ minHeight: 36, justifyContent: 'center' }}
            >
              <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: t.primary }}>
                {more ? 'Show less' : 'Show more'}
              </Text>
            </Pressable>
          </>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <FileText size={16} color={t.textMuted} />
            <Hint>No synopsis available.</Hint>
          </View>
        )}
      </Section>

      {volumeSeries ? <ProgressCard s={s} /> : null}

      {tocEntries.length > 0 && toc.data?.fileId != null ? (
        <Section
          title="Contents"
          action={
            <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11, color: t.textMuted }}>
              from the {s.files?.format?.split(' ')[0] ?? 'book'} file
            </Text>
          }
        >
          <Panel testID="series-contents">
            {tocEntries.slice(0, 8).map((c, i) => (
              <Pressable
                key={`${c.loc}-${i}`}
                accessibilityRole="button"
                onPress={() => onOpenToc(toc.data!.fileId!)}
                style={({ pressed }) => ({
                  minHeight: 50,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  paddingHorizontal: 14,
                  borderTopWidth: i === 0 ? 0 : 1,
                  borderTopColor: t.border,
                  backgroundColor: pressed ? t.hover : t.surface,
                })}
              >
                <Text
                  style={{
                    width: 20,
                    fontFamily: fonts.mono.regular,
                    fontSize: 12,
                    color: t.textMuted,
                  }}
                >
                  {i + 1}
                </Text>
                <Text
                  numberOfLines={1}
                  style={{ flex: 1, fontFamily: fonts.sans.regular, fontSize: 14.5, color: t.text }}
                >
                  {c.title}
                </Text>
                <ChevronRight size={16} color={t.textMuted} />
              </Pressable>
            ))}
          </Panel>
          {tocEntries.length > 8 ? (
            <Text
              style={{
                marginTop: 8,
                textAlign: 'center',
                fontSize: 13,
                color: t.textMuted,
                fontFamily: fonts.sans.regular,
              }}
            >
              {tocEntries.length - 8} more in the reader
            </Text>
          ) : null}
        </Section>
      ) : null}

      {collection ? (
        <Section title="Part of a collection">
          <Pressable
            testID="part-of-series-row"
            accessibilityRole="button"
            accessibilityLabel={`Open collection ${collection.summary.name}`}
            onPress={onOpenCollection}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 14,
              padding: 14,
              borderRadius: 16,
              borderWidth: 1,
              borderColor: t.border,
              backgroundColor: pressed ? t.hover : t.surface,
            })}
          >
            <View style={{ width: 44, height: 64 }}>
              <View
                style={{
                  position: 'absolute',
                  top: -4,
                  left: 5,
                  width: 44,
                  height: 64,
                  borderRadius: 6,
                  backgroundColor: t.elevated2,
                }}
              />
              <View style={{ width: 44 }}>
                <Cover
                  uri={s.coverUrl}
                  hue={hueFromString(s.title)}
                  type={s.contentType}
                  radius={6}
                  ratio={44 / 64}
                />
              </View>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text
                numberOfLines={1}
                style={{ fontFamily: fonts.sans.semibold, fontSize: 15, color: t.text }}
              >
                {collection.summary.name}
              </Text>
              <Text style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: t.textMuted }}>
                {collection.position != null
                  ? `Book ${collection.position} of ${collection.total}`
                  : `${collection.total} books`}
              </Text>
              {collection.total > 0 && collection.total <= 12 ? (
                <View style={{ flexDirection: 'row', gap: 4, marginTop: 6 }}>
                  {Array.from({ length: collection.total }, (_, i) => (
                    <View
                      key={i}
                      style={{
                        height: 6,
                        width: 20,
                        borderRadius: 3,
                        backgroundColor: i + 1 === collection.position ? t.primary : t.elevated2,
                      }}
                    />
                  ))}
                </View>
              ) : null}
            </View>
            <BookCopy size={16} color={t.textMuted} />
          </Pressable>
        </Section>
      ) : null}

      {suwaEligible ? (
        <Section title="Suwayomi" action={<Badge tone="neutral">ADMIN</Badge>}>
          <SuwayomiCard seriesId={s.id} />
        </Section>
      ) : null}

      <Section title="Details">
        <View testID="series-facts" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {detailFacts(s).map((f) => (
            <View
              key={f.k}
              style={{
                width: '48.5%',
                borderRadius: 16,
                padding: 12,
                borderWidth: 1,
                borderColor: t.border,
                backgroundColor: t.surface,
              }}
            >
              <Text
                style={{
                  fontFamily: fonts.mono.regular,
                  fontSize: 10,
                  letterSpacing: 1.4,
                  textTransform: 'uppercase',
                  color: t.textMuted,
                }}
              >
                {f.k}
              </Text>
              <Text
                numberOfLines={1}
                style={{
                  marginTop: 4,
                  fontFamily: f.mono ? fonts.mono.regular : fonts.sans.regular,
                  fontSize: 14.5,
                  color: t.text,
                }}
              >
                {f.v}
              </Text>
            </View>
          ))}
        </View>
        {s.currentDir || s.rootPath ? (
          <View
            style={{
              marginTop: 8,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              borderRadius: 16,
              paddingLeft: 12,
              paddingVertical: 4,
              borderWidth: 1,
              borderColor: t.border,
              backgroundColor: t.surface,
            }}
          >
            <Folder size={16} color={t.textMuted} />
            <Text
              testID="series-folder"
              numberOfLines={1}
              style={{ flex: 1, fontFamily: fonts.mono.regular, fontSize: 12.5, color: t.text }}
            >
              {s.currentDir ?? s.rootPath}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Copy folder path"
              onPress={() => {
                Clipboard.setString(s.currentDir ?? s.rootPath ?? '');
                toast({ message: 'Folder path copied' });
              }}
              style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
            >
              <Copy size={16} color={t.textMuted} />
            </Pressable>
          </View>
        ) : null}
      </Section>
    </View>
  );
}

/** "Your progress" segmented bar: read / on disk unread / not on disk. */
function ProgressCard({ s }: { s: SeriesDetail }) {
  const t = useTokens();
  const vols: Volume[] = [...s.volumesList].sort((a, b) => Number(a.number) - Number(b.number));
  const read = vols.filter((v) => v.read === 'finished').length;
  const onDisk = vols.filter((v) => volumeState(v) === 'owned' && v.read !== 'finished').length;
  const notOnDisk = vols.length - read - onDisk;
  const unreadColor = t.textMuted;
  const legend: [string, string][] = [
    [t.primary, `Read ${read}`],
    [unreadColor, `On disk, unread ${onDisk}`],
    [t.elevated2, `Not on disk ${notOnDisk}`],
  ];
  return (
    <Section title="Your progress">
      <Panel testID="series-progress" style={{ padding: 16 }}>
        <Text style={{ fontFamily: fonts.sans.regular, fontSize: 15, color: t.textMuted }}>
          <Text style={{ fontFamily: fonts.display.semibold, fontSize: 22, color: t.text }}>
            {read}
          </Text>
          {` of ${vols.length} ${unitsFor(s.contentType).many} read`}
        </Text>
        <View
          style={{
            flexDirection: 'row',
            gap: 2,
            height: 10,
            marginTop: 12,
            borderRadius: 5,
            overflow: 'hidden',
          }}
        >
          {vols.map((v) => (
            <View
              key={v.id}
              style={{
                flex: 1,
                backgroundColor:
                  v.read === 'finished'
                    ? t.primary
                    : volumeState(v) === 'owned'
                      ? unreadColor
                      : t.elevated2,
              }}
            />
          ))}
        </View>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            columnGap: 16,
            rowGap: 4,
            marginTop: 12,
          }}
        >
          {legend.map(([c, l]) => (
            <View key={l} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: c }} />
              <Text style={{ fontFamily: fonts.sans.regular, fontSize: 12.5, color: t.textMuted }}>
                {l}
              </Text>
            </View>
          ))}
        </View>
      </Panel>
    </Section>
  );
}

/**
 * Suwayomi link card (mock `SuwaCard`) on the real link: loading, error +
 * Retry, not linked, suggested (Confirm / Reject), linked (Unlink), needs a
 * choice (Switch to chapters) and broken. Picking a different source happens
 * on the web for now.
 */
function SuwayomiCard({ seriesId }: { seriesId: number }) {
  const t = useTokens();
  const q = useSuwayomiLink(seriesId, true);
  const act = useSuwayomiAction(seriesId);
  const update = useUpdateSeries(seriesId);
  const run = (a: Parameters<typeof act.mutate>[0], done: string) =>
    act.mutate(a, {
      onSuccess: () => toast({ message: done }),
      onError: () => toast({ message: 'Couldn’t update the Suwayomi link', tone: 'err' }),
    });
  const box = (children: React.ReactNode, border?: string) => (
    <Panel testID="suwayomi-card" borderColor={border} style={{ padding: 16 }}>
      {children}
    </Panel>
  );
  const row = (children: React.ReactNode) => (
    <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>{children}</View>
  );

  if (q.isLoading) {
    return box(
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <ActivityIndicator size="small" color={t.textMuted} />
        <Hint>Checking the Suwayomi link</Hint>
      </View>,
    );
  }
  if (q.isError || !q.data) {
    return box(
      <>
        <Hint>Couldn’t load the Suwayomi link.</Hint>
        {row(<SoftButton label="Retry" onPress={() => void q.refetch()} />)}
      </>,
      t.err,
    );
  }
  const { link, needsGranularityChoice } = q.data;
  if (!link || link.status === 'rejected') {
    return box(
      <Hint>
        Not linked. Link this series to a Suwayomi source from the web app and new chapters download
        on their own.
      </Hint>,
    );
  }
  if (link.status === 'proposed') {
    return box(
      <>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Badge tone="primary" icon={Sparkles}>
            Suggested
          </Badge>
          <Text
            numberOfLines={1}
            style={{ flex: 1, fontFamily: fonts.sans.semibold, fontSize: 14.5, color: t.text }}
          >
            {link.sourceName}
          </Text>
        </View>
        <Text
          style={{
            marginTop: 6,
            fontFamily: fonts.sans.regular,
            fontSize: 13.5,
            color: t.textMuted,
          }}
        >
          {link.mangaTitle}
          {link.chapterCount != null ? ` · ${link.chapterCount} chapters` : ''}. New chapters would
          download on their own.
        </Text>
        {row(
          <>
            <SoftButton
              testID="suwayomi-reject"
              label="Reject"
              onPress={() => run('reject', 'Suggestion rejected')}
            />
            <SoftButton
              testID="suwayomi-confirm"
              tone="primary"
              label="Confirm"
              onPress={() =>
                run(needsGranularityChoice ? 'confirm-switch' : 'confirm', 'Link confirmed')
              }
            />
          </>,
        )}
      </>,
      t.primary,
    );
  }
  if (link.status === 'broken') {
    return box(
      <>
        <Text style={{ fontFamily: fonts.sans.regular, fontSize: 13.5, color: t.text }}>
          {link.brokenReason ?? `The linked manga is no longer available on ${link.sourceName}.`}
        </Text>
        <Hint>Re-link it from the web app.</Hint>
        {row(<SoftButton label="Unlink" onPress={() => run('unlink', 'Unlinked from Suwayomi')} />)}
      </>,
      t.err,
    );
  }
  if (needsGranularityChoice) {
    return box(
      <>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <AlertTriangle size={16} color={t.warn} />
          <Text style={{ flex: 1, fontFamily: fonts.sans.regular, fontSize: 13.5, color: t.text }}>
            This source has no volume numbers, so it can’t fill a volume-based series.
          </Text>
        </View>
        {row(
          <SoftButton
            tone="primary"
            label="Switch to chapters"
            onPress={() =>
              update.mutate(
                { granularity: 'chapter' },
                {
                  onSuccess: () => {
                    void q.refetch();
                    toast({ message: 'Switched to chapters' });
                  },
                  onError: () => toast({ message: 'Couldn’t switch to chapters', tone: 'err' }),
                },
              )
            }
          />,
        )}
      </>,
      t.warn,
    );
  }
  return box(
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Link2 size={16} color={t.ok} />
        <Text
          numberOfLines={1}
          style={{ flex: 1, fontFamily: fonts.sans.semibold, fontSize: 14.5, color: t.text }}
        >
          {link.sourceName}
        </Text>
      </View>
      <Text
        style={{ marginTop: 6, fontFamily: fonts.sans.regular, fontSize: 13.5, color: t.textMuted }}
      >
        {link.mangaTitle}
        {link.chapterCount != null ? ` · ${link.chapterCount} chapters` : ''}
      </Text>
      {row(
        <SoftButton
          testID="suwayomi-unlink"
          label="Unlink"
          onPress={() => run('unlink', 'Unlinked from Suwayomi')}
        />,
      )}
    </>,
  );
}
