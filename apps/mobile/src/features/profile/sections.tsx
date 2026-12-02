// Profile screen sections (mock `MobileProfile.tsx`): header card, reading
// now, recent activity, format donut, 12-week trend, year heatmap and the
// finished shelf. Presentational: the screen passes data + callbacks.

import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import Svg, { Circle, Polyline } from 'react-native-svg';
import {
  Activity,
  BookOpen,
  Clock,
  Download,
  Flame,
  Grid3x3,
  Headphones,
  Plus,
  TrendingUp,
  Trophy,
  type LucideIcon,
} from 'lucide-react-native';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardHeader,
  Cover,
  Donut,
  ProgressBar,
  SeeAll,
  Skeleton,
  TypePill,
  TYPE_NAME,
  typeColor,
} from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { mixSolid, TRANSPARENT } from '@/theme/color';
import { relativeTime } from '@/features/settings/matcher/format';
import type { UserProfileResponse } from '@/api/schemas';
import {
  activityVerb,
  finishedTitle,
  finishedUnit,
  formatParts,
  heatGrid,
  heatMix,
  hoursLabel,
  minsLabel,
  rankLabel,
  readingTitle,
  trendAverage,
  trendPoints,
  utcToday,
  visibleEmail,
  volumeLabel,
} from './model';

type Data = UserProfileResponse;
const ACTIVITY_PREVIEW = 4;

/** Tablet cards: 20px padding, no top margin (the column spaces them), optionally filling the row height. */
const TABLET_PAD = 20;
/** Width of the leading identity column on two-pane tablets. */
export const TABLET_ASIDE = 320;

function Block({
  icon,
  title,
  action,
  children,
  testID,
  tablet,
  fill,
}: {
  icon: LucideIcon;
  title: string;
  action?: ReactNode;
  children: ReactNode;
  testID: string;
  tablet?: boolean | undefined;
  fill?: boolean | undefined;
}) {
  return (
    <Card
      testID={testID}
      style={{
        marginTop: tablet ? 0 : 16,
        ...(tablet ? { padding: TABLET_PAD } : null),
        ...(fill ? { flex: 1 } : null),
      }}
    >
      <CardHeader icon={icon} title={title} action={action} />
      <View style={{ marginTop: -2, ...(fill ? { flex: 1 } : null) }}>{children}</View>
    </Card>
  );
}

function EmptyCopy({ title, body, testID }: { title?: string; body: string; testID?: string }) {
  const t = useTokens();
  return (
    <View testID={testID} style={{ paddingVertical: title ? 12 : 10, alignItems: 'center' }}>
      {title ? (
        <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 14.5, color: t.text }}>
          {title}
        </Text>
      ) : null}
      <Text
        style={{
          marginTop: title ? 2 : 0,
          fontFamily: fonts.sans.regular,
          fontSize: 13.5,
          lineHeight: 18,
          color: t.textMuted,
          textAlign: 'center',
        }}
      >
        {body}
      </Text>
    </View>
  );
}

function StatTile({
  icon: Icon,
  label,
  value,
  unit,
  small,
  testID,
}: {
  icon?: LucideIcon;
  label: string;
  value: string;
  unit: string;
  small?: boolean;
  testID?: string;
}) {
  const t = useTokens();
  return (
    <View
      testID={testID}
      style={{
        flex: 1,
        borderRadius: 16,
        backgroundColor: t.elevated,
        padding: small ? 10 : 12,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {Icon ? <Icon size={14} color={t.textMuted} strokeWidth={2} /> : null}
        <Text style={[text.eyebrow, { fontSize: 10, color: t.textMuted }]} numberOfLines={1}>
          {label}
        </Text>
      </View>
      <Text
        style={{
          marginTop: 4,
          fontFamily: fonts.display.semibold,
          fontSize: small ? 18 : 22,
          lineHeight: small ? 23 : 28,
          color: t.text,
          fontVariant: ['tabular-nums'],
        }}
      >
        {value}
        {unit ? (
          <Text
            style={{ fontFamily: fonts.sans.medium, fontSize: small ? 11 : 12, color: t.textMuted }}
          >{` ${unit}`}</Text>
        ) : null}
      </Text>
    </View>
  );
}

// ---------------------------------------------------------------- header

export function HeaderCard({
  data,
  isNew,
  avatarUrl,
  avatarLocalPath,
  tablet,
}: {
  data: Data;
  isNew: boolean;
  avatarUrl: string | null;
  avatarLocalPath?: string | null | undefined;
  /** Tablet: centred identity column (88px avatar, 26px name). */
  tablet?: boolean | undefined;
}) {
  const t = useTokens();
  const { member, stats } = data;
  const email = visibleEmail(data);
  const rank = rankLabel(data);
  return (
    <Card
      testID="profile-header"
      style={{ marginTop: tablet ? 0 : 16, ...(tablet ? { padding: TABLET_PAD } : null) }}
    >
      <View
        style={
          tablet
            ? { alignItems: 'center', gap: 12 }
            : { flexDirection: 'row', alignItems: 'center', gap: 14 }
        }
      >
        <Avatar
          size={tablet ? 88 : 64}
          name={member.name}
          email={member.avatarSeed}
          avatarUrl={avatarUrl}
          avatarLocalPath={avatarLocalPath ?? null}
          testID="profile-avatar"
        />
        <View
          style={tablet ? { alignItems: 'center', maxWidth: '100%' } : { flex: 1, minWidth: 0 }}
        >
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: tablet ? 'center' : 'flex-start',
              gap: 6,
            }}
          >
            <Text
              testID="profile-name"
              numberOfLines={1}
              style={{
                fontFamily: fonts.display.semibold,
                fontSize: tablet ? 26 : 22,
                lineHeight: tablet ? 32 : 28,
                color: t.text,
                flexShrink: 1,
              }}
            >
              {member.name}
            </Text>
            {data.isYou ? (
              <Badge tone="primary" testID="profile-you-badge">
                YOU
              </Badge>
            ) : null}
            <Badge tone="neutral" testID="profile-role-badge">
              {member.roleLabel.toUpperCase()}
            </Badge>
          </View>
          {email ? (
            <Text
              testID="profile-email"
              numberOfLines={1}
              style={[text.mono, { color: t.textMuted }]}
            >
              {email}
            </Text>
          ) : null}
          <View
            style={{
              marginTop: 4,
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: tablet ? 'center' : 'flex-start',
              columnGap: 6,
              rowGap: 2,
            }}
          >
            <Text style={[text.rowSub, { color: t.textMuted }]}>Joined {member.joinedLabel}</Text>
            {!isNew && member.favType ? (
              <View
                testID="profile-loves"
                style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
              >
                <Text style={[text.rowSub, { color: t.textMuted }]}>· Loves</Text>
                <TypePill type={member.favType} size="xs" testID="profile-loves-pill" />
              </View>
            ) : null}
          </View>
        </View>
      </View>
      <View style={{ marginTop: tablet ? 20 : 16, gap: 8 }}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <StatTile
            testID="profile-stat-time"
            icon={Clock}
            label="Total time"
            value={hoursLabel(stats.minutes)}
            unit="hrs"
          />
          <StatTile
            testID="profile-stat-finished"
            icon={BookOpen}
            label="Finished"
            value={String(stats.booksFinished)}
            unit={finishedUnit(member.favType)}
          />
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <StatTile
            testID="profile-stat-streak"
            icon={Flame}
            label="Streak"
            value={String(stats.streakDays)}
            unit="days"
          />
          <StatTile
            testID="profile-stat-rank"
            icon={Trophy}
            label="Server rank"
            value={rank.value}
            unit={rank.unit}
          />
        </View>
      </View>
    </Card>
  );
}

// ---------------------------------------------------------------- reading now

export function ReadingSection({
  data,
  resolveUri,
  onOpenSeries,
  onOpenLibrary,
  tablet,
}: {
  data: Data;
  resolveUri: (u: string | null) => string | null;
  onOpenSeries: (seriesId: number) => void;
  onOpenLibrary: () => void;
  tablet?: boolean | undefined;
}) {
  const t = useTokens();
  const items = data.continueItems;
  const bleed = tablet ? TABLET_PAD : 16;
  return (
    <Block icon={BookOpen} title={readingTitle(items)} testID="profile-reading" tablet={tablet}>
      {items.length === 0 ? (
        <View style={{ alignItems: 'center', paddingVertical: 8 }}>
          <EmptyCopy title="Nothing in progress" body="Open a title to start reading." />
          <Button
            label="Open library"
            size="sm"
            onPress={onOpenLibrary}
            testID="profile-open-library"
            style={{ marginTop: 8 }}
          />
        </View>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginHorizontal: -bleed }}
          contentContainerStyle={{ paddingHorizontal: bleed, gap: tablet ? 16 : 12 }}
        >
          {items.map((r) => (
            <Pressable
              key={r.readableKey}
              testID={`profile-reading-${r.seriesId}`}
              accessibilityRole="button"
              accessibilityLabel={`${r.title}, ${r.pct}%`}
              onPress={() => onOpenSeries(r.seriesId)}
              style={({ pressed }) => ({ width: tablet ? 120 : 104, opacity: pressed ? 0.8 : 1 })}
            >
              <Cover uri={resolveUri(r.coverUrl)} title={r.title} type={r.contentType}>
                <View style={{ position: 'absolute', top: 6, left: 6 }}>
                  <TypePill
                    type={r.contentType}
                    size="xs"
                    testID={`profile-reading-pill-${r.seriesId}`}
                  />
                </View>
              </Cover>
              <Text
                numberOfLines={1}
                style={{ marginTop: 6, fontFamily: fonts.sans.medium, fontSize: 13, color: t.text }}
              >
                {r.title}
              </Text>
              <View style={{ marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <ProgressBar
                  pct={r.pct}
                  style={{ flex: 1 }}
                  testID={`profile-reading-progress-${r.seriesId}`}
                />
                <Text
                  style={{ fontFamily: fonts.mono.regular, fontSize: 10.5, color: t.textMuted }}
                >
                  {r.pct}%
                </Text>
              </View>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </Block>
  );
}

// ---------------------------------------------------------------- activity

export function ActivitySection({
  data,
  resolveUri,
  onOpenSeries,
  tablet,
  fill,
}: {
  data: Data;
  resolveUri: (u: string | null) => string | null;
  onOpenSeries: (seriesId: number) => void;
  tablet?: boolean | undefined;
  fill?: boolean | undefined;
}) {
  const t = useTokens();
  const [all, setAll] = useState(false);
  const rows = all ? data.activity : data.activity.slice(0, ACTIVITY_PREVIEW);
  const more = data.activity.length > ACTIVITY_PREVIEW;
  return (
    <Block
      icon={Activity}
      title="Recent activity"
      testID="profile-activity"
      tablet={tablet}
      fill={fill}
      action={
        more ? (
          <SeeAll
            label={all ? 'Show less' : 'See all'}
            onPress={() => setAll((v) => !v)}
            testID="profile-activity-toggle"
          />
        ) : undefined
      }
    >
      {data.activity.length === 0 ? (
        <EmptyCopy
          testID="profile-activity-empty"
          title="No activity yet"
          body="Reading, finishing and adding titles will show up here."
        />
      ) : (
        <View>
          {rows.map((a, i) => {
            const v = activityVerb(a.kind, a.contentType);
            const Glyph =
              v.glyph === 'download'
                ? Download
                : v.glyph === 'plus'
                  ? Plus
                  : v.glyph === 'headphones'
                    ? Headphones
                    : BookOpen;
            const vol = a.contentType
              ? volumeLabel(a.contentType, a.volumeNumber, a.volumeTitle)
              : null;
            const body = (
              <>
                <View
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 16,
                    backgroundColor: t.elevated,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Glyph size={14} color={t.textMuted} strokeWidth={2} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text
                    numberOfLines={2}
                    style={{
                      fontFamily: fonts.sans.regular,
                      fontSize: 14,
                      lineHeight: 19,
                      color: t.text,
                    }}
                  >
                    {`${v.verb} `}
                    <Text style={{ fontFamily: fonts.sans.medium }}>
                      {a.seriesTitle ?? 'a title'}
                    </Text>
                    {vol ? <Text style={{ color: t.textMuted }}>{` · ${vol}`}</Text> : null}
                  </Text>
                  <Text
                    style={{ fontFamily: fonts.mono.regular, fontSize: 11, color: t.textMuted }}
                  >
                    {relativeTime(a.createdAt)}
                  </Text>
                </View>
                {a.contentType ? (
                  <View style={{ width: 30 }}>
                    <Cover
                      uri={resolveUri(a.coverUrl)}
                      title={a.seriesTitle ?? undefined}
                      type={a.contentType}
                      size="sm"
                      ratio={30 / 44}
                      radius={4}
                    />
                  </View>
                ) : null}
              </>
            );
            const style = {
              flexDirection: 'row' as const,
              alignItems: 'center' as const,
              gap: 12,
              minHeight: 52,
              paddingVertical: 8,
              borderTopWidth: i === 0 ? 0 : 1,
              borderTopColor: t.border,
            };
            return a.seriesId != null ? (
              <Pressable
                key={a.id}
                testID={`profile-activity-${a.id}`}
                accessibilityRole="button"
                onPress={() => onOpenSeries(a.seriesId!)}
                style={style}
              >
                {body}
              </Pressable>
            ) : (
              <View key={a.id} testID={`profile-activity-${a.id}`} style={style}>
                {body}
              </View>
            );
          })}
        </View>
      )}
    </Block>
  );
}

// ---------------------------------------------------------------- format

export function FormatSection({
  data,
  isNew,
  tablet,
  fill,
}: {
  data: Data;
  isNew: boolean;
  tablet?: boolean | undefined;
  fill?: boolean | undefined;
}) {
  const t = useTokens();
  const parts = formatParts(data.format.byType);
  const total = parts.reduce((a, [, v]) => a + v, 0);
  return (
    <Block
      icon={Grid3x3}
      title="By format · all time"
      testID="profile-format"
      tablet={tablet}
      fill={fill}
    >
      {isNew || total === 0 ? (
        <EmptyCopy testID="profile-format-empty" body="Nothing read yet." />
      ) : (
        <View
          style={
            tablet
              ? { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 }
              : { flexDirection: 'row', alignItems: 'center', gap: 16 }
          }
        >
          <Donut
            size={124}
            thickness={14}
            track={t.elevated2}
            segments={parts.map(([type, v]) => ({ color: typeColor(t, type), value: v }))}
          >
            <Text
              style={{
                fontFamily: fonts.display.semibold,
                fontSize: 22,
                lineHeight: 26,
                color: t.text,
                fontVariant: ['tabular-nums'],
              }}
            >
              {hoursLabel(total)}
            </Text>
            <Text style={[text.eyebrow, { fontSize: 9.5, color: t.textMuted }]}>Hours</Text>
          </Donut>
          <View style={tablet ? { alignSelf: 'stretch' } : { flex: 1, minWidth: 0 }}>
            {parts.map(([type, v]) => (
              <View
                key={type}
                testID={`profile-format-${type}`}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 32 }}
              >
                <View
                  style={{
                    width: 10,
                    height: 10,
                    borderRadius: 3,
                    backgroundColor: typeColor(t, type),
                  }}
                />
                <Text
                  numberOfLines={1}
                  style={{ flex: 1, fontFamily: fonts.sans.regular, fontSize: 13.5, color: t.text }}
                >
                  {TYPE_NAME[type]}
                </Text>
                <Text style={[text.mono, { color: t.text, fontVariant: ['tabular-nums'] }]}>
                  {minsLabel(v)}
                </Text>
              </View>
            ))}
          </View>
        </View>
      )}
    </Block>
  );
}

// ---------------------------------------------------------------- trend

export function TrendSection({
  data,
  isNew,
  tablet,
}: {
  data: Data;
  isNew: boolean;
  tablet?: boolean | undefined;
}) {
  const t = useTokens();
  const trend = isNew || data.trend.length === 0 ? Array<number>(12).fill(0) : data.trend;
  const [w, setW] = useState(0);
  const H = tablet ? 96 : 64;
  const pts = w > 0 ? trendPoints(trend, w - 4, H) : [];
  const last = pts[pts.length - 1];
  return (
    <Block
      icon={TrendingUp}
      title="12-week trend"
      testID="profile-trend"
      tablet={tablet}
      action={
        isNew ? undefined : (
          <Text testID="profile-trend-avg" style={[text.mono, { color: t.textMuted }]}>
            {`${minsLabel(trendAverage(trend))}/wk`}
          </Text>
        )
      }
    >
      <View
        accessible
        accessibilityLabel="Minutes read per week, last 12 weeks"
        onLayout={(e) => setW(e.nativeEvent.layout.width)}
        style={{ height: H }}
      >
        {w > 0 ? (
          <Svg width={w} height={H}>
            <Polyline
              points={pts.map((p) => `${p.x + 2},${p.y}`).join(' ')}
              fill="none"
              stroke={t.primary}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {last ? <Circle cx={last.x + 2} cy={last.y} r={3.5} fill={t.primary} /> : null}
          </Svg>
        ) : null}
      </View>
      <View style={{ marginTop: 4, flexDirection: 'row', justifyContent: 'space-between' }}>
        {['12w', '8w', '4w', 'Now'].map((l) => (
          <Text
            key={l}
            style={{
              fontFamily: fonts.mono.regular,
              fontSize: 10.5,
              textTransform: 'uppercase',
              color: t.textMuted,
            }}
          >
            {l}
          </Text>
        ))}
      </View>
    </Block>
  );
}

// ---------------------------------------------------------------- heatmap

const CELL = 9;
const TABLET_CELL = 10;
const GAP = 3;

export function HeatmapSection({
  data,
  isNew,
  today = utcToday(),
  tablet,
}: {
  data: Data;
  isNew: boolean;
  today?: string;
  /** Tablet: 10px cells and the three day counts in the card header instead of tiles. */
  tablet?: boolean | undefined;
}) {
  const t = useTokens();
  const grid = useMemo(
    () => heatGrid(isNew ? [] : data.heatmap, today),
    [data.heatmap, isNew, today],
  );
  const scroller = useRef<ScrollView>(null);
  const color = (level: number) =>
    level <= 0 ? t.elevated2 : mixSolid(t.primary, t.elevated2, heatMix(level));
  const cell = tablet ? TABLET_CELL : CELL;
  const bleed = tablet ? TABLET_PAD : 16;
  const counts: [string, number, string][] = [
    ['Active', isNew ? 0 : data.activeDays, 'profile-heat-active'],
    ['Current', data.stats.streakDays, 'profile-heat-current'],
    ['Longest', isNew ? 0 : data.longestStreak, 'profile-heat-longest'],
  ];
  return (
    <Block
      icon={Flame}
      title="Reading activity · last year"
      testID="profile-heatmap"
      tablet={tablet}
      action={
        tablet ? (
          <View style={{ flexDirection: 'row', gap: 16 }}>
            {counts.map(([label, v, id]) => (
              <Text
                key={id}
                testID={id}
                style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: t.textMuted }}
              >
                {`${label} `}
                <Text style={{ fontFamily: fonts.mono.medium, color: t.text }}>{v}</Text>
                {'d'}
              </Text>
            ))}
          </View>
        ) : undefined
      }
    >
      {tablet ? null : (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {counts.map(([label, v, id]) => (
            <StatTile key={id} small label={label} value={String(v)} unit="days" testID={id} />
          ))}
        </View>
      )}
      <ScrollView
        ref={scroller}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -bleed, marginTop: tablet ? 0 : 12 }}
        contentContainerStyle={{ paddingHorizontal: bleed }}
        onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: false })}
      >
        <View
          testID="profile-heat-grid"
          accessible
          accessibilityLabel="Daily reading over the last year"
          style={{ flexDirection: 'row', gap: GAP }}
        >
          {grid.map((week, wi) => (
            <View key={wi} style={{ gap: GAP }}>
              {week.map((level, di) => (
                <View
                  key={di}
                  style={{
                    width: cell,
                    height: cell,
                    borderRadius: 2,
                    backgroundColor: level === null ? TRANSPARENT : color(level),
                  }}
                />
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
      <View
        style={{
          marginTop: 8,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'flex-end',
          gap: 4,
        }}
      >
        <Text style={{ fontFamily: fonts.mono.regular, fontSize: 10, color: t.textMuted }}>
          Less
        </Text>
        {[0, 1, 2, 3, 4].map((l) => (
          <View
            key={l}
            style={{ width: cell, height: cell, borderRadius: 2, backgroundColor: color(l) }}
          />
        ))}
        <Text style={{ fontFamily: fonts.mono.regular, fontSize: 10, color: t.textMuted }}>
          More
        </Text>
      </View>
    </Block>
  );
}

// ---------------------------------------------------------------- finished

export function FinishedSection({
  data,
  resolveUri,
  onOpenSeries,
  tablet,
}: {
  data: Data;
  resolveUri: (u: string | null) => string | null;
  onOpenSeries: (seriesId: number) => void;
  /** Tablet: a wrapping grid of 104px-minimum covers instead of a rail. */
  tablet?: boolean | undefined;
}) {
  const t = useTokens();
  const items = data.finished;
  const [gridW, setGridW] = useState(0);
  const GAP = 16;
  const MIN = 104;
  const cols = Math.max(1, Math.floor((gridW + GAP) / (MIN + GAP)));
  const cellW = gridW > 0 ? (gridW - GAP * (cols - 1)) / cols : MIN;
  return (
    <Block icon={Trophy} title={finishedTitle(items)} testID="profile-finished" tablet={tablet}>
      {items.length === 0 ? (
        <EmptyCopy testID="profile-finished-empty" body="No finished titles yet." />
      ) : tablet ? (
        <View
          testID="profile-finished-grid"
          onLayout={(e) => setGridW(e.nativeEvent.layout.width)}
          style={{ flexDirection: 'row', flexWrap: 'wrap', gap: GAP }}
        >
          {gridW > 0
            ? items.map((b) => {
                const vol = volumeLabel(b.contentType, b.volumeNumber, b.volumeTitle);
                return (
                  <Pressable
                    key={b.readableKey}
                    testID={`profile-finished-${b.seriesId}`}
                    accessibilityRole="button"
                    accessibilityLabel={b.title}
                    onPress={() => onOpenSeries(b.seriesId)}
                    style={({ pressed }) => ({ width: cellW, opacity: pressed ? 0.8 : 1 })}
                  >
                    <Cover uri={resolveUri(b.coverUrl)} title={b.title} type={b.contentType}>
                      <View style={{ position: 'absolute', top: 8, left: 8 }}>
                        <TypePill
                          type={b.contentType}
                          size="xs"
                          testID={`profile-finished-pill-${b.seriesId}`}
                        />
                      </View>
                    </Cover>
                    <Text
                      numberOfLines={1}
                      style={{
                        marginTop: 6,
                        fontFamily: fonts.sans.medium,
                        fontSize: 13,
                        color: t.text,
                      }}
                    >
                      {b.title}
                    </Text>
                    {vol ? (
                      <Text
                        numberOfLines={1}
                        style={{
                          fontFamily: fonts.mono.regular,
                          fontSize: 11,
                          color: t.textMuted,
                        }}
                      >
                        {vol}
                      </Text>
                    ) : null}
                  </Pressable>
                );
              })
            : null}
        </View>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginHorizontal: -16 }}
          contentContainerStyle={{ paddingHorizontal: 16, gap: 12 }}
        >
          {items.map((b) => {
            const vol = volumeLabel(b.contentType, b.volumeNumber, b.volumeTitle);
            return (
              <Pressable
                key={b.readableKey}
                testID={`profile-finished-${b.seriesId}`}
                accessibilityRole="button"
                accessibilityLabel={b.title}
                onPress={() => onOpenSeries(b.seriesId)}
                style={({ pressed }) => ({ width: 92, opacity: pressed ? 0.8 : 1 })}
              >
                <Cover uri={resolveUri(b.coverUrl)} title={b.title} type={b.contentType}>
                  <View style={{ position: 'absolute', top: 6, left: 6 }}>
                    <TypePill
                      type={b.contentType}
                      size="xs"
                      testID={`profile-finished-pill-${b.seriesId}`}
                    />
                  </View>
                </Cover>
                <Text
                  numberOfLines={1}
                  style={{
                    marginTop: 6,
                    fontFamily: fonts.sans.medium,
                    fontSize: 12.5,
                    color: t.text,
                  }}
                >
                  {b.title}
                </Text>
                {vol ? (
                  <Text
                    numberOfLines={1}
                    style={{ fontFamily: fonts.mono.regular, fontSize: 10.5, color: t.textMuted }}
                  >
                    {vol}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </Block>
  );
}

// ---------------------------------------------------------------- loading

export function ProfileSkeleton({ twoPane }: { twoPane?: boolean | undefined } = {}) {
  if (twoPane) {
    return (
      <View
        testID="profile-loading"
        accessibilityLabel="Loading profile"
        style={{ flexDirection: 'row', gap: 16 }}
      >
        <View style={{ width: TABLET_ASIDE }}>
          <Skeleton variant="line" width="100%" height={360} style={{ borderRadius: 22 }} />
        </View>
        <View style={{ flex: 1, gap: 16 }}>
          <Skeleton variant="line" width="100%" height={200} style={{ borderRadius: 22 }} />
          <Skeleton variant="line" width="100%" height={220} style={{ borderRadius: 22 }} />
        </View>
      </View>
    );
  }
  return (
    <View
      testID="profile-loading"
      accessibilityLabel="Loading profile"
      style={{ marginTop: 16, gap: 12 }}
    >
      {[188, 160, 200].map((h) => (
        <Skeleton key={h} variant="line" width="100%" height={h} style={{ borderRadius: 22 }} />
      ))}
    </View>
  );
}
