import type { ReactNode } from 'react';
import { Pressable, Text, View, type GestureResponderEvent } from 'react-native';
import { BellOff, CheckCircle2, ChevronRight, Download, Folder } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { TRANSPARENT } from '@/theme/color';
import { Cover } from '@/components/Cover';
import { Badge, TypePill, menuAccessibilityProps, type MenuItem } from '@/components/kit';
import { useAuth } from '@/auth/AuthContext';
import { resolveAssetUri } from '@/api/asset';
import type { SeriesSummary } from '@/api/schemas';
import type { BookSeriesSummary } from '@/api/schemas/book-series';
import { countLine, bookType, healthBadge } from '../libraryModel';
import { bookStatus, freshLabel, seriesCardA11yLabel, seriesDotState } from '../cardStatus';
import { CoverStatusDot, NewChip } from '../StatusChips';
import { CTX_LONG_PRESS_MS } from '@/components/kit';
import { isRecentlyUpdated, updatedLabel } from './model';

type Press = (e: GestureResponderEvent) => void;

/** Lane widths of the wide list (design grid `40 2.2fr 112 1.1fr 84 1fr 16`). */
const LANE = { type: 112, updated: 84 };

/** Column headings of the wide list. */
export function TabletListHeader() {
  const t = useTokens();
  const head = (label: string, style: object) => (
    <Text
      style={[
        {
          fontFamily: fonts.mono.regular,
          fontSize: 11,
          letterSpacing: 1.3,
          textTransform: 'uppercase',
          color: t.textMuted,
        },
        style,
      ]}
    >
      {label}
    </Text>
  );
  return (
    <View
      testID="library-list-header"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 16,
        paddingHorizontal: 12,
        paddingBottom: 8,
        borderBottomWidth: 1,
        borderBottomColor: t.border,
      }}
    >
      <View style={{ width: 40 }} />
      {head('Title', { flex: 2.2 })}
      {head('Type', { width: LANE.type })}
      {head('Owned', { flex: 1.1 })}
      {head('Updated', { width: LANE.updated })}
      {head('Group', { flex: 1 })}
      <View style={{ width: 16 }} />
    </View>
  );
}

/**
 * Row shell with fixed lanes (design `Row`): cover / title block / type /
 * owned / updated / group / chevron when `lanes`, else the compact row where
 * the lane facts sit under the title (`compact` node).
 */
function Row({
  testID,
  label,
  onPress,
  onLongPress,
  menuItems,
  lanes,
  leading,
  title,
  compact,
  type,
  owned,
  updated,
  group,
}: {
  testID: string;
  label: string;
  onPress: () => void;
  onLongPress?: Press | undefined;
  /** The long-press menu's items, offered as accessibility actions too. */
  menuItems?: readonly MenuItem[] | undefined;
  lanes: boolean;
  leading: ReactNode;
  title: ReactNode;
  compact?: ReactNode;
  type?: ReactNode;
  owned?: ReactNode;
  updated?: ReactNode;
  group?: ReactNode;
}) {
  const t = useTokens();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={CTX_LONG_PRESS_MS}
      {...menuAccessibilityProps(menuItems)}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 16,
        minHeight: 72,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 12,
        backgroundColor: pressed ? t.hover : TRANSPARENT,
      })}
    >
      <View style={{ width: 40, height: 56 }}>{leading}</View>
      <View style={{ flex: lanes ? 2.2 : 1, minWidth: 0 }}>
        {title}
        {!lanes ? compact : null}
      </View>
      {lanes ? (
        <>
          <View style={{ width: LANE.type }}>{type}</View>
          <View style={{ flex: 1.1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {owned}
          </View>
          <View style={{ width: LANE.updated }}>{updated}</View>
          <View style={{ flex: 1, minWidth: 0 }}>{group}</View>
        </>
      ) : null}
      <ChevronRight size={16} color={t.textMuted} />
    </Pressable>
  );
}

function useServerUrl(): string {
  const { state } = useAuth();
  return state.status === 'authenticated' ? state.creds.serverUrl : '';
}

const mono = (color: string, size = 12.5) => ({
  fontFamily: fonts.mono.regular,
  fontSize: size,
  color,
});

/** Series row. */
export function TabletSeriesRow({
  series,
  lanes,
  now,
  deviceName,
  downloadProgress,
  onDevice,
  groupPath,
  onPress,
  onLongPress,
  menuItems,
}: {
  series: SeriesSummary;
  lanes: boolean;
  now: number;
  deviceName: string;
  downloadProgress?: number | null | undefined;
  onDevice?: boolean | undefined;
  /** Group path shown in the Group lane (every row shows it; "-" at the root). */
  groupPath?: string | null | undefined;
  onPress: () => void;
  onLongPress?: Press | undefined;
  menuItems?: readonly MenuItem[] | undefined;
}) {
  const t = useTokens();
  const uri = resolveAssetUri(useServerUrl(), series.coverUrl);
  const fresh = freshLabel(series);
  const health = healthBadge(series, downloadProgress);
  const dot = (
    <CoverStatusDot
      testID={`list-row-dot-${series.id}`}
      state={seriesDotState(series, downloadProgress)}
      fresh={fresh !== null}
      size="sm"
    />
  );
  const healthNode = health ? (
    <Badge tone={health.tone} icon={health.downloading ? Download : undefined}>
      {health.label}
    </Badge>
  ) : null;
  const upd = updatedLabel(series.lastFileAt, now);
  const updColor = isRecentlyUpdated(series.lastFileAt, now) ? t.text : t.textMuted;
  return (
    <Row
      testID={`list-row-${series.id}`}
      label={seriesCardA11yLabel(series, downloadProgress, !!onDevice, deviceName)}
      onPress={onPress}
      onLongPress={onLongPress}
      menuItems={menuItems}
      lanes={lanes}
      leading={
        <View style={{ flex: 1 }}>
          <Cover uri={uri} type={series.contentType} title={series.title} size="sm" radius={6} />
          {series.readState === 'reading' ? (
            <View
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                height: 3,
                backgroundColor: t.scrim,
              }}
            />
          ) : null}
        </View>
      }
      title={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text
            numberOfLines={1}
            style={{
              flexShrink: 1,
              fontFamily: fonts.sans.semibold,
              fontSize: 15.5,
              color: t.text,
            }}
          >
            {series.title}
          </Text>
          {fresh !== null ? (
            <NewChip testID={`list-row-new-${series.id}`} label={fresh} long />
          ) : null}
          {!series.monitored ? (
            <BellOff size={14} color={t.textMuted} accessibilityLabel="Not monitored" />
          ) : null}
          {onDevice ? (
            <Download size={14} color={t.textMuted} accessibilityLabel={`On ${deviceName}`} />
          ) : null}
          {series.readState === 'finished' ? (
            <CheckCircle2 size={14} color={t.primary} accessibilityLabel="Finished" />
          ) : null}
        </View>
      }
      compact={
        <View
          style={{
            marginTop: 4,
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <TypePill type={series.contentType} size="xs" />
          <Text style={mono(t.textMuted, 11)}>{countLine(series)}</Text>
          {dot}
          {healthNode}
          <Text style={mono(t.textMuted, 11)}>{`· ${upd}`}</Text>
        </View>
      }
      type={<TypePill type={series.contentType} size="xs" />}
      owned={
        <>
          <Text numberOfLines={1} style={[mono(t.textMuted), { flexShrink: 1 }]}>
            {countLine(series)}
          </Text>
          {dot}
          {healthNode}
        </>
      }
      updated={<Text style={mono(updColor)}>{upd}</Text>}
      group={
        groupPath ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Folder size={14} color={t.textMuted} />
            <Text
              numberOfLines={1}
              style={{ flex: 1, fontFamily: fonts.sans.regular, fontSize: 13, color: t.textMuted }}
            >
              {groupPath}
            </Text>
          </View>
        ) : (
          <Text style={{ color: t.textMuted, opacity: 0.6 }}>-</Text>
        )
      }
    />
  );
}

/** Book series (collection) row. */
export function TabletBookRow({
  book,
  members,
  lanes,
  now,
  liveProgress,
  groupPath,
  onPress,
}: {
  book: BookSeriesSummary;
  members: SeriesSummary[];
  lanes: boolean;
  now: number;
  liveProgress?: ReadonlyMap<number, number> | undefined;
  groupPath?: string | null | undefined;
  onPress: () => void;
}) {
  const t = useTokens();
  const uri = resolveAssetUri(
    useServerUrl(),
    book.coverUrl ?? (members.find((m) => m.coverUrl) ?? members[0])?.coverUrl ?? null,
  );
  const type = bookType(book);
  const st = bookStatus(book, members, liveProgress);
  const newest = members.reduce<string | null>(
    (a, m) => (m.lastFileAt && (!a || m.lastFileAt > a) ? m.lastFileAt : a),
    null,
  );
  const dot = <CoverStatusDot testID={`book-row-dot-${book.id}`} state={st.state} size="sm" />;
  return (
    <Row
      testID={`book-series-row-${book.id}`}
      label={`${book.name}, book series, ${st.long}, ${st.owned} of ${st.total} books`}
      onPress={onPress}
      lanes={lanes}
      leading={<Cover uri={uri} type={type} title={book.name} size="sm" radius={6} />}
      title={
        <>
          <Text
            numberOfLines={1}
            style={{ fontFamily: fonts.sans.semibold, fontSize: 15.5, color: t.text }}
          >
            {book.name}
          </Text>
          <Text style={mono(t.textMuted, 12)}>{`Book series · ${members.length} books`}</Text>
        </>
      }
      compact={
        <View style={{ marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <TypePill type={type} size="xs" />
          {dot}
          <Text style={mono(t.textMuted, 11)}>{st.long}</Text>
        </View>
      }
      type={<TypePill type={type} size="xs" />}
      owned={
        <>
          {dot}
          <Text numberOfLines={1} style={[mono(t.textMuted), { flexShrink: 1 }]}>
            {st.long}
          </Text>
        </>
      }
      updated={
        <Text style={mono(isRecentlyUpdated(newest, now) ? t.text : t.textMuted)}>
          {updatedLabel(newest, now)}
        </Text>
      }
      group={
        groupPath ? (
          <Text
            numberOfLines={1}
            style={{ fontFamily: fonts.sans.regular, fontSize: 13, color: t.textMuted }}
          >
            {groupPath}
          </Text>
        ) : null
      }
    />
  );
}

/** Group row (counts only). */
export function TabletGroupRow({
  testID,
  name,
  subline,
  lanes,
  onPress,
  onLongPress,
  menuItems,
}: {
  testID: string;
  name: string;
  subline: string;
  lanes: boolean;
  onPress: () => void;
  onLongPress?: Press | undefined;
  menuItems?: readonly MenuItem[] | undefined;
}) {
  const t = useTokens();
  return (
    <Row
      testID={testID}
      label={`Group ${name}, ${subline}`}
      onPress={onPress}
      onLongPress={onLongPress}
      menuItems={menuItems}
      lanes={lanes}
      leading={
        <View
          style={{
            flex: 1,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: t.border,
            backgroundColor: t.elevated,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Folder size={16} color={t.textMuted} />
        </View>
      }
      title={
        <>
          <Text
            numberOfLines={1}
            style={{ fontFamily: fonts.sans.semibold, fontSize: 15.5, color: t.text }}
          >
            {name}
          </Text>
          <Text style={mono(t.textMuted, 12)}>{`Group · ${subline}`}</Text>
        </>
      }
    />
  );
}
