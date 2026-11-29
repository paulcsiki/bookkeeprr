import { Pressable, Text, View } from 'react-native';
import { ArrowUpRight, Gauge, Pause, Play, Trash2 } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { Badge, Button, Eyebrow, TypePill } from '@/components/kit';
import type { Download } from '@/api/schemas';
import { downloadTitle } from '../activityMeta';
import { QUEUE_BADGE, RowCover } from '../rows';
import {
  QUEUE_LABEL,
  canPause,
  canRemoveQueued,
  isSuwayomi,
  queueMeta,
  queueState,
} from '../model';
import { downloadFacts } from '../sheets';

/**
 * The selected download's facts and actions (tablet design list / detail
 * split, trailing side): cover, type and state badges, title, the meta line,
 * a facts grid, the release, a stalling hint and the role-allowed actions.
 * Members get Open series only.
 */
export function QueueDetailPanel({
  d,
  now,
  admin,
  onTogglePause,
  onImport,
  onOpenSeries,
  onRemove,
}: {
  d: Download;
  now: number;
  admin: boolean;
  onTogglePause: (d: Download) => void;
  onImport: (d: Download) => void;
  onOpenSeries: (d: Download) => void;
  onRemove: (d: Download) => void;
}) {
  const t = useTokens();
  const state = queueState(d, now);
  const badge = QUEUE_BADGE[state];
  return (
    <View
      testID="queue-detail"
      style={{
        padding: 20,
        borderRadius: 22,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.surface,
      }}
    >
      <View style={{ flexDirection: 'row', gap: 16, alignItems: 'flex-end' }}>
        <RowCover d={d} width={80} height={120} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {d.series?.contentType ? <TypePill type={d.series.contentType} size="xs" /> : null}
            <Badge tone={badge.tone} icon={badge.icon}>
              {QUEUE_LABEL[state]}
            </Badge>
          </View>
          <Text
            style={{
              marginTop: 8,
              fontFamily: fonts.display.semibold,
              fontSize: 22,
              lineHeight: 27,
              color: t.text,
            }}
          >
            {downloadTitle(d)}
          </Text>
          <Text
            style={{
              marginTop: 4,
              fontFamily: fonts.mono.regular,
              fontSize: 12,
              color: t.textMuted,
            }}
          >
            {queueMeta(d, now)}
          </Text>
        </View>
      </View>
      <View style={{ marginTop: 16, flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {downloadFacts(d, now).map(([k, v]) => (
          <View
            key={k}
            style={{
              flexBasis: '47%',
              flexGrow: 1,
              padding: 12,
              borderRadius: 16,
              backgroundColor: t.elevated,
            }}
          >
            <Eyebrow>{k}</Eyebrow>
            <Text
              numberOfLines={2}
              style={{ marginTop: 4, fontFamily: fonts.sans.regular, fontSize: 14, color: t.text }}
            >
              {v}
            </Text>
          </View>
        ))}
      </View>
      {d.release?.title ? (
        <Text
          selectable
          style={{
            marginTop: 8,
            padding: 10,
            borderRadius: 12,
            overflow: 'hidden',
            backgroundColor: t.sunken,
            fontFamily: fonts.mono.regular,
            fontSize: 11.5,
            color: t.textMuted,
          }}
        >
          {d.release.title}
        </Text>
      ) : null}
      {state === 'stalling' ? (
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
          <Gauge size={16} color={t.warn} style={{ marginTop: 2 }} />
          <Text style={{ flex: 1, fontFamily: fonts.sans.regular, fontSize: 13, color: t.warn }}>
            No data and 0 seeders. If it stays stuck, bookkeeprr gives up and searches again.
          </Text>
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16 }}>
        {admin && state === 'waiting' ? (
          <Button
            label="Import now"
            testID="queue-detail-import"
            onPress={() => onImport(d)}
            style={{ height: 44 }}
          />
        ) : null}
        {admin && canPause(d, now) ? (
          <Button
            label={state === 'paused' ? 'Resume' : 'Pause'}
            icon={state === 'paused' ? Play : Pause}
            variant="secondary"
            testID="queue-detail-pause"
            onPress={() => onTogglePause(d)}
            style={{ height: 44 }}
          />
        ) : null}
        {d.series ? (
          <Button
            label="Open series"
            icon={ArrowUpRight}
            variant="secondary"
            testID="queue-detail-open-series"
            onPress={() => onOpenSeries(d)}
            style={{ height: 44 }}
          />
        ) : null}
        {admin && canRemoveQueued(state) ? (
          <Pressable
            testID="queue-detail-remove"
            accessibilityRole="button"
            onPress={() => onRemove(d)}
            style={({ pressed }) => ({
              height: 44,
              paddingHorizontal: 14,
              borderRadius: 14,
              flexDirection: 'row',
              gap: 8,
              alignItems: 'center',
              backgroundColor: pressed ? t.hover : undefined,
            })}
          >
            <Trash2 size={16} color={t.err} />
            <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 14.5, color: t.err }}>
              Remove
            </Text>
          </Pressable>
        ) : null}
      </View>
      {admin && isSuwayomi(d) ? (
        <Text
          style={{
            marginTop: 12,
            fontFamily: fonts.sans.regular,
            fontSize: 12.5,
            color: t.textMuted,
          }}
        >
          {"Suwayomi chapters can't be paused."}
        </Text>
      ) : null}
    </View>
  );
}
