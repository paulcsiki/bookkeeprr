// Phone Activity rows (mock `QueueRow`, `FailedRow`, history and task items).
// Containers are plain Views carrying the row testID; tappable parts are
// sibling Pressables, so iOS never folds the inner buttons out of the UI tree.

import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  CircleDashed,
  Clock,
  Download as DownloadIcon,
  FileCheck2,
  ListChecks,
  Loader2,
  Pause,
  Play,
  Repeat2,
  X,
  type LucideIcon,
} from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { Badge, Cover, ProgressBar, TypePill, type BadgeTone } from '@/components/kit';
import { useAuth } from '@/auth/AuthContext';
import { resolveAssetUri } from '@/api/asset';
import type { Download } from '@/api/schemas';
import type { JobListItem } from '@/api/hooks/useJobs';
import { downloadCoverUrl, downloadTitle } from './activityMeta';
import { downloadA11yLabel } from './HistoryRow';
import {
  QUEUE_LABEL,
  TASK_LABEL,
  canPause,
  clockTime,
  failureReason,
  historyNote,
  historyTime,
  queueMeta,
  queuePct,
  queueState,
  relativeTime,
  taskDetail,
  taskName,
  taskTone,
  type QueueState,
  type TaskTone,
} from './model';

export const QUEUE_BADGE: Record<QueueState, { tone: BadgeTone; icon: LucideIcon }> = {
  downloading: { tone: 'info', icon: DownloadIcon },
  queued: { tone: 'neutral', icon: Clock },
  paused: { tone: 'neutral', icon: Pause },
  stalling: { tone: 'warn', icon: AlertTriangle },
  waiting: { tone: 'neutral', icon: CircleDashed },
  importing: { tone: 'primary', icon: Loader2 },
};

const TASK_BADGE: Record<TaskTone, { tone: BadgeTone; icon: LucideIcon }> = {
  running: { tone: 'primary', icon: Loader2 },
  waiting: { tone: 'neutral', icon: Clock },
  done: { tone: 'ok', icon: CheckCircle2 },
  failed: { tone: 'err', icon: AlertTriangle },
  cancelled: { tone: 'neutral', icon: Clock },
  interrupted: { tone: 'warn', icon: AlertTriangle },
};

export function RowCover({ d, width, height }: { d: Download; width: number; height: number }) {
  const { state } = useAuth();
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';
  return (
    <View style={{ width, height }}>
      <Cover
        uri={resolveAssetUri(serverUrl, downloadCoverUrl(d))}
        title={downloadTitle(d)}
        type={d.series?.contentType}
        ratio={width / height}
        radius={6}
        size="sm"
      />
    </View>
  );
}

function TitleLine({ d, size }: { d: Download; size: number }) {
  const t = useTokens();
  return (
    <Text
      numberOfLines={1}
      style={{ fontFamily: fonts.sans.semibold, fontSize: size, color: t.text }}
    >
      {downloadTitle(d)}
    </Text>
  );
}

const mono = (color: string, size = 11) => ({
  fontFamily: fonts.mono.regular,
  fontSize: size,
  lineHeight: size + 4,
  color,
});

/** Selection ring for Android multi-select. */
function useSelectedStyle(selected: boolean | undefined) {
  const t = useTokens();
  return selected ? { borderColor: t.primary, borderWidth: 2 } : null;
}

// ------------------------------------------------------------------ queue --

export function QueueCard({
  d,
  now,
  admin,
  selected,
  onOpen,
  onLongPress,
  onTogglePause,
  onImport,
}: {
  d: Download;
  now: number;
  admin: boolean;
  selected?: boolean | undefined;
  onOpen: () => void;
  onLongPress?: (() => void) | undefined;
  onTogglePause: () => void;
  onImport: () => void;
}) {
  const t = useTokens();
  const state = queueState(d, now);
  const badge = QUEUE_BADGE[state];
  const pct = queuePct(d, now);
  const barTone =
    state === 'stalling'
      ? 'warn'
      : state === 'paused' || state === 'queued'
        ? 'neutral'
        : state === 'importing' || state === 'waiting'
          ? 'primary'
          : 'info';
  const title = downloadTitle(d);
  return (
    <View
      testID={`queue-row-${d.id}`}
      style={[
        {
          borderRadius: 16,
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: t.surface,
          padding: 12,
        },
        useSelectedStyle(selected),
      ]}
    >
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Pressable
          testID={`queue-open-${d.id}`}
          accessibilityRole="button"
          accessibilityLabel={`${title}, ${QUEUE_LABEL[state]}`}
          accessibilityState={selected === undefined ? undefined : { selected }}
          onPress={onOpen}
          onLongPress={onLongPress}
          delayLongPress={450}
          style={({ pressed }) => ({
            flex: 1,
            flexDirection: 'row',
            gap: 12,
            minWidth: 0,
            opacity: pressed ? 0.8 : 1,
          })}
        >
          <RowCover d={d} width={48} height={72} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <TitleLine d={d} size={15} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
              {d.series?.contentType ? <TypePill type={d.series.contentType} size="xs" /> : null}
              <Badge tone={badge.tone} icon={badge.icon} testID={`queue-state-${d.id}`}>
                {QUEUE_LABEL[state]}
              </Badge>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6 }}>
              {state === 'importing' ? <FileCheck2 size={12} color={t.textMuted} /> : null}
              <Text
                numberOfLines={1}
                style={[mono(state === 'stalling' ? t.warn : t.textMuted), { flex: 1 }]}
              >
                {queueMeta(d, now)}
              </Text>
            </View>
          </View>
        </Pressable>
        {admin && state === 'waiting' ? (
          <Pressable
            testID={`queue-import-${d.id}`}
            accessibilityRole="button"
            accessibilityLabel={`Import ${title}`}
            onPress={onImport}
            style={{
              alignSelf: 'center',
              height: 36,
              paddingHorizontal: 12,
              borderRadius: 12,
              justifyContent: 'center',
              backgroundColor: t.primary,
            }}
          >
            <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 13, color: t.primaryFg }}>
              Import
            </Text>
          </Pressable>
        ) : admin && canPause(d, now) ? (
          <Pressable
            testID={`queue-pause-${d.id}`}
            accessibilityRole="button"
            accessibilityLabel={state === 'paused' ? `Resume ${title}` : `Pause ${title}`}
            onPress={onTogglePause}
            style={({ pressed }) => ({
              alignSelf: 'center',
              width: 40,
              height: 40,
              borderRadius: 20,
              alignItems: 'center',
              justifyContent: 'center',
              borderWidth: 1,
              borderColor: t.border,
              backgroundColor: pressed ? t.hover : t.elevated,
            })}
          >
            {state === 'paused' ? (
              <Play size={16} color={t.text} strokeWidth={2} />
            ) : (
              <Pause size={16} color={t.text} strokeWidth={2} />
            )}
          </Pressable>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 }}>
        <View style={{ flex: 1 }}>
          <ProgressBar pct={pct} tone={barTone} height={6} testID={`queue-progress-${d.id}`} />
        </View>
        <Text style={[mono(t.text), { width: 36, textAlign: 'right' }]}>{`${pct}%`}</Text>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- blocked --

export function BlockedItem({
  d,
  now,
  admin,
  busy,
  first,
  selected,
  onRetry,
  onRemove,
  onLongPress,
  onPress,
}: {
  d: Download;
  now: number;
  admin: boolean;
  busy: boolean;
  first: boolean;
  selected?: boolean | undefined;
  onRetry: () => void;
  onRemove: () => void;
  onLongPress?: (() => void) | undefined;
  onPress?: (() => void) | undefined;
}) {
  const t = useTokens();
  const [open, setOpen] = useState(false);
  const title = downloadTitle(d);
  const meta = [
    d.release?.title,
    d.release?.indexerName,
    relativeTime(d.completedAt ?? d.addedAt, now),
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <View
      testID={`history-row-${d.id}`}
      style={[
        { padding: 12, borderTopWidth: first ? 0 : 1, borderTopColor: t.border },
        selected ? { backgroundColor: t.elevated2 } : null,
      ]}
    >
      <Pressable
        testID={`blocked-open-${d.id}`}
        accessibilityLabel={downloadA11yLabel(d)}
        accessibilityState={selected === undefined ? undefined : { selected }}
        onLongPress={onLongPress}
        onPress={onPress}
        delayLongPress={450}
        disabled={!onLongPress && !onPress}
        style={{ flexDirection: 'row', gap: 12 }}
      >
        <RowCover d={d} width={44} height={64} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <TitleLine d={d} size={15} />
          <Text
            style={{ fontFamily: fonts.sans.regular, fontSize: 13, color: t.text, marginTop: 2 }}
          >
            {failureReason(d)}
          </Text>
          <Text numberOfLines={1} style={[mono(t.textMuted), { marginTop: 2 }]}>
            {meta}
          </Text>
        </View>
      </Pressable>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          marginTop: 10,
          paddingLeft: 56,
        }}
      >
        {admin ? (
          <Pressable
            testID={`blocked-retry-${d.id}`}
            accessibilityRole="button"
            accessibilityLabel={`Search again for ${title}`}
            disabled={busy}
            onPress={onRetry}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              height: 36,
              paddingHorizontal: 12,
              borderRadius: 12,
              backgroundColor: t.primary,
              opacity: busy ? 0.6 : 1,
            }}
          >
            {busy ? (
              <Loader2 size={16} color={t.primaryFg} />
            ) : (
              <Repeat2 size={16} color={t.primaryFg} />
            )}
            <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 13.5, color: t.primaryFg }}>
              {busy ? 'Searching' : 'Search again'}
            </Text>
          </Pressable>
        ) : null}
        <Pressable
          testID={`blocked-details-${d.id}`}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={open ? 'Hide details' : 'Details'}
          onPress={() => setOpen((o) => !o)}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            height: 36,
            paddingHorizontal: 8,
          }}
        >
          <Text style={{ fontFamily: fonts.sans.regular, fontSize: 13, color: t.textMuted }}>
            Details
          </Text>
          <ChevronDown
            size={14}
            color={t.textMuted}
            style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}
          />
        </Pressable>
        <View style={{ flex: 1 }} />
        {admin ? (
          <Pressable
            testID={`blocked-remove-${d.id}`}
            accessibilityRole="button"
            accessibilityLabel={`Remove failed download ${title}`}
            onPress={onRemove}
            hitSlop={6}
            style={({ pressed }) => ({
              width: 36,
              height: 36,
              borderRadius: 18,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: pressed ? t.hover : undefined,
            })}
          >
            <X size={16} color={t.textMuted} />
          </Pressable>
        ) : null}
      </View>
      {open ? (
        <Text
          testID={`history-error-${d.id}`}
          selectable
          style={[
            mono(t.textMuted),
            {
              marginTop: 8,
              marginLeft: 56,
              padding: 10,
              borderRadius: 12,
              backgroundColor: t.sunken,
            },
          ]}
        >
          {d.error ?? 'failed'}
        </Text>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- history --

export function HistoryItem({ d, first }: { d: Download; first: boolean }) {
  const t = useTokens();
  const superseded = d.status === 'superseded';
  const imported = d.status === 'imported' || d.status === 'completed';
  const at = historyTime(d);
  return (
    <View
      testID={`history-row-${d.id}`}
      accessible
      accessibilityLabel={downloadA11yLabel(d)}
      style={{
        flexDirection: 'row',
        gap: 12,
        padding: 12,
        borderTopWidth: first ? 0 : 1,
        borderTopColor: t.border,
        opacity: superseded ? 0.6 : 1,
      }}
    >
      <RowCover d={d} width={40} height={56} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <TitleLine d={d} size={14.5} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
          {d.series?.contentType ? <TypePill type={d.series.contentType} size="xs" /> : null}
          {superseded ? (
            <Badge tone="neutral" icon={Repeat2}>
              Replaced
            </Badge>
          ) : imported ? (
            <Badge tone="ok" icon={CheckCircle2}>
              Imported
            </Badge>
          ) : (
            <Badge tone="neutral">{d.status.charAt(0).toUpperCase() + d.status.slice(1)}</Badge>
          )}
        </View>
        <Text numberOfLines={1} style={[mono(t.textMuted), { marginTop: 4 }]}>
          {historyNote(d)}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={mono(t.textMuted)}>{Number.isFinite(at) ? clockTime(at) : ''}</Text>
        {d.release?.indexerName ? (
          <Text style={mono(t.textMuted)}>{d.release.indexerName}</Text>
        ) : null}
      </View>
    </View>
  );
}

// ------------------------------------------------------------------ tasks --

export function TaskItem({ job, now }: { job: JobListItem; now: number }) {
  const t = useTokens();
  const tone = taskTone(job.status);
  const badge = TASK_BADGE[tone];
  const detail = taskDetail(job.kind);
  const started = relativeTime(job.startedAt ?? job.scheduledFor, now);
  return (
    <View
      testID={`task-row-${job.id}`}
      style={{
        borderRadius: 16,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.surface,
        padding: 14,
        flexDirection: 'row',
        gap: 12,
      }}
    >
      <View
        style={{
          width: 36,
          height: 36,
          borderRadius: 12,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: t.elevated,
        }}
      >
        <ListChecks size={18} color={t.textMuted} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text
            numberOfLines={1}
            style={{ flexShrink: 1, fontFamily: fonts.sans.semibold, fontSize: 15, color: t.text }}
          >
            {taskName(job.kind)}
          </Text>
          <Badge tone={badge.tone} icon={badge.icon}>
            {TASK_LABEL[tone]}
          </Badge>
        </View>
        {detail ? (
          <Text
            style={{
              fontFamily: fonts.sans.regular,
              fontSize: 13,
              color: t.textMuted,
              marginTop: 2,
            }}
          >
            {detail}
          </Text>
        ) : null}
        {job.error ? (
          <Text style={[mono(t.err), { marginTop: 4 }]} numberOfLines={3}>
            {job.error}
          </Text>
        ) : null}
        <Text style={[mono(t.textMuted), { marginTop: 4 }]}>
          {[started, job.attempt > 1 ? `attempt ${job.attempt}` : null].filter(Boolean).join(' · ')}
        </Text>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- shared --

/** Solid icon tile used by group headers and banners. */
export function IconTile({ icon: Icon, bg, fg }: { icon: LucideIcon; bg: string; fg: string }) {
  return (
    <View
      style={{
        width: 36,
        height: 36,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: bg,
      }}
    >
      <Icon size={18} color={fg} strokeWidth={2} />
    </View>
  );
}
