import type { ReactNode } from 'react';
import { View, Text, Pressable } from 'react-native';
import { BellOff, CheckCircle2, ChevronRight, Download } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { TRANSPARENT } from '@/theme/color';
import { Cover } from '@/components/Cover';
import { Badge, TypePill, useDeviceNoun } from '@/components/kit';
import { useAuth } from '@/auth/AuthContext';
import { resolveAssetUri } from '@/api/asset';
import { countLine, healthBadge, publicationDot } from './libraryModel';
import { freshLabel, seriesCardA11yLabel, seriesDotState } from './cardStatus';
import { CoverStatusDot, NewChip } from './StatusChips';
import type { SeriesSummary } from '@/api/schemas';

/**
 * Shared list-view row shell (mock `Row`): 72px min height, a 38x56 leading
 * tile, the content, a trailing chevron (or a selection check), hairline
 * divider, `hover` pressed state.
 */
export function LibraryRowShell({
  testID,
  label,
  onPress,
  onLongPress,
  leading,
  children,
  selected,
}: {
  testID: string;
  label: string;
  onPress: () => void;
  onLongPress?: (() => void) | undefined;
  leading: ReactNode;
  children: ReactNode;
  selected?: boolean | undefined;
}) {
  const t = useTokens();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={selected === undefined ? undefined : { selected }}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        minHeight: 72,
        paddingVertical: 10,
        borderBottomWidth: 1,
        borderBottomColor: t.border,
        backgroundColor: selected ? t.elevated : pressed ? t.hover : TRANSPARENT,
      })}
    >
      <View style={{ width: 38, height: 56 }}>{leading}</View>
      <View style={{ flex: 1, minWidth: 0 }}>{children}</View>
      {selected ? (
        <CheckCircle2 size={20} color={t.primary} />
      ) : (
        <ChevronRight size={16} color={t.textMuted} />
      )}
    </Pressable>
  );
}

interface Props {
  series: SeriesSummary;
  onPress: () => void;
  onLongPress?: (() => void) | undefined;
  downloadProgress?: number | null | undefined;
  onPhone?: boolean | undefined;
  selected?: boolean | undefined;
  /** Second line: the group path in flat mode, else nothing extra. */
  groupPath?: string | undefined;
}

/**
 * Library list row for a series (mock list `Row`): cover, title with the
 * "NEW · Vol 14" chip and the not-monitored / on-this-phone glyphs, a context
 * line (group path or the publication status), then type pill + count line +
 * on-disk dot + health badge + finished (primary).
 */
export function ListRow({
  series,
  onPress,
  onLongPress,
  downloadProgress,
  onPhone,
  selected,
  groupPath,
}: Props) {
  const t = useTokens();
  const device = useDeviceNoun();
  const { state } = useAuth();
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';
  const coverUri = resolveAssetUri(serverUrl, series.coverUrl);
  const health = healthBadge(series, downloadProgress);
  const pub = publicationDot(series);
  const context = [pub?.label, groupPath].filter(Boolean).join(' · ');
  const fresh = freshLabel(series);
  return (
    <LibraryRowShell
      testID={`list-row-${series.id}`}
      label={seriesCardA11yLabel(series, downloadProgress, !!onPhone, device)}
      onPress={onPress}
      onLongPress={onLongPress}
      selected={selected}
      leading={
        <Cover uri={coverUri} type={series.contentType} title={series.title} size="sm" radius={6} />
      }
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Text
          numberOfLines={1}
          style={{ flexShrink: 1, fontFamily: fonts.sans.semibold, fontSize: 15, color: t.text }}
        >
          {series.title}
        </Text>
        {fresh !== null ? (
          <NewChip testID={`list-row-new-${series.id}`} label={fresh} long />
        ) : null}
        {!series.monitored ? (
          <BellOff size={14} color={t.textMuted} accessibilityLabel="Not monitored" />
        ) : null}
        {onPhone ? (
          <Download size={14} color={t.textMuted} accessibilityLabel={`On ${device}`} />
        ) : null}
      </View>
      {context ? (
        <Text
          numberOfLines={1}
          style={{ fontFamily: fonts.sans.regular, fontSize: 12.5, color: t.textMuted }}
        >
          {context}
        </Text>
      ) : null}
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
        <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11, color: t.textMuted }}>
          {countLine(series)}
        </Text>
        <CoverStatusDot
          testID={`list-row-dot-${series.id}`}
          state={seriesDotState(series, downloadProgress)}
          fresh={fresh !== null}
          size="sm"
        />
        {health ? (
          <Badge tone={health.tone} icon={health.downloading ? Download : undefined}>
            {health.label}
          </Badge>
        ) : null}
        {series.readState === 'finished' ? (
          <CheckCircle2 size={14} color={t.primary} accessibilityLabel="Finished" />
        ) : null}
      </View>
    </LibraryRowShell>
  );
}
