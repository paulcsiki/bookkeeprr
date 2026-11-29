// Blocked, History and Tasks bodies of the tablet Activity. Rows,
// copy and rules are the phone ones (features/activity/rows.tsx, model.ts).

import { Children, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Repeat2,
  X,
  type LucideIcon,
} from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { mixSolid } from '@/theme/color';
import { Badge, Button, TypePill, useKitPlatform } from '@/components/kit';
import type { Download } from '@/api/schemas';
import { downloadTitle } from '../activityMeta';
import { BlockedItem, IconTile, RowCover, TaskItem } from '../rows';
import { HistoryItem } from '../rows';
import {
  FAILURE_COPY,
  clockTime,
  failureGroups,
  historyDays,
  historyNote,
  historyTime,
} from '../model';
import type { ActivityController } from '../useActivityController';
import { FoldPanes } from './FoldPanes';

/** Items dealt into `cols` side-by-side columns (round robin), each column flexing equally. */
export function ColumnGrid({
  cols,
  gap = 12,
  children,
}: {
  cols: number;
  gap?: number;
  children: ReactNode;
}) {
  const items = Children.toArray(children);
  if (cols <= 1) return <View style={{ gap }}>{items}</View>;
  const columns: ReactNode[][] = Array.from({ length: cols }, () => []);
  items.forEach((it, i) => columns[i % cols]!.push(it));
  const column = (c: ReactNode[]) => <View style={{ gap }}>{c}</View>;
  if (cols === 2)
    return <FoldPanes gap={gap} left={column(columns[0]!)} right={column(columns[1]!)} />;
  return (
    <View style={{ flexDirection: 'row', gap, alignItems: 'flex-start' }}>
      {columns.map((c, i) => (
        <View key={i} style={{ flex: 1, minWidth: 0, gap }}>
          {c}
        </View>
      ))}
    </View>
  );
}

/** A centred icon, title and line (empty views). */
export function EmptyBlock({
  icon: Icon,
  title,
  body,
  children,
}: {
  icon: LucideIcon;
  title: string;
  body: string;
  children?: ReactNode;
}) {
  const t = useTokens();
  return (
    <View style={{ alignItems: 'center', alignSelf: 'center', maxWidth: 440, paddingTop: 56 }}>
      <View
        style={{
          width: 56,
          height: 56,
          borderRadius: 16,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: t.elevated,
        }}
      >
        <Icon size={24} color={t.textMuted} />
      </View>
      <Text style={{ marginTop: 16, fontFamily: fonts.sans.semibold, fontSize: 18, color: t.text }}>
        {title}
      </Text>
      <Text
        style={{
          marginTop: 6,
          textAlign: 'center',
          fontFamily: fonts.sans.regular,
          fontSize: 14.5,
          lineHeight: 22,
          color: t.textMuted,
        }}
      >
        {body}
      </Text>
      {children}
    </View>
  );
}

// ---------------------------------------------------------------- blocked --

/** Failure groups in two columns (one below `twoPane`), banner and Search again on one row. */
export function BlockedView({ c, twoPane }: { c: ActivityController; twoPane: boolean }) {
  const t = useTokens();
  const android = useKitPlatform() === 'android';
  const { b, admin, online, now } = c;
  if (b.blocked.length === 0) {
    return (
      <EmptyBlock
        icon={CheckCircle2}
        title="No failed downloads"
        body="When a download stalls or a file fails the check, it shows up here with what went wrong and what to do."
      />
    );
  }
  const n = b.blocked.length;
  const groups = failureGroups(b.blocked);
  return (
    <View>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 12,
          marginBottom: 16,
        }}
      >
        {!c.bannerGone ? (
          <View
            testID="failure-banner"
            accessibilityRole="alert"
            style={{
              flex: 1,
              minWidth: 320,
              flexDirection: 'row',
              alignItems: 'flex-start',
              gap: 12,
              padding: 14,
              borderRadius: 16,
              backgroundColor: t.err,
            }}
          >
            <AlertTriangle size={18} color={t.statusFg} style={{ marginTop: 1 }} />
            <Text
              style={{
                flex: 1,
                fontFamily: fonts.sans.regular,
                fontSize: 14,
                lineHeight: 19,
                color: t.statusFg,
              }}
            >
              <Text style={{ fontFamily: fonts.sans.semibold }}>
                {`${n} ${n === 1 ? 'download needs' : 'downloads need'} attention.`}
              </Text>
              {admin ? ' Search again to find a release.' : ''}
            </Text>
            <Pressable
              testID="failure-banner-dismiss"
              accessibilityRole="button"
              accessibilityLabel="Dismiss"
              onPress={c.dismissBanner}
              hitSlop={8}
              style={{
                width: 28,
                height: 28,
                borderRadius: 14,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: mixSolid(t.statusFg, t.err, 0.15),
              }}
            >
              <X size={16} color={t.statusFg} />
            </Pressable>
          </View>
        ) : null}
        {admin ? (
          <Button
            label={`Search again for all ${n}`}
            icon={Repeat2}
            testID="btn-retry-all-failed"
            loading={c.retryAllPending}
            disabled={!online}
            onPress={() => c.retryRows(b.blocked)}
            style={{ height: 48, paddingHorizontal: 20, borderRadius: android ? 24 : 16 }}
          />
        ) : null}
      </View>
      <ColumnGrid cols={twoPane ? 2 : 1} gap={16}>
        {groups.map(({ kind, rows: list }) => {
          const copy = FAILURE_COPY[kind];
          const closed = c.closedGroups.has(kind);
          return (
            <View
              key={kind}
              testID={`failure-group-${kind}`}
              style={{
                borderRadius: 16,
                borderWidth: 1,
                borderColor: t.border,
                backgroundColor: t.surface,
                overflow: 'hidden',
              }}
            >
              <Pressable
                testID={`failure-group-toggle-${kind}`}
                accessibilityRole="button"
                accessibilityState={{ expanded: !closed }}
                onPress={() =>
                  c.setClosedGroups((prev) => {
                    const next = new Set(prev);
                    if (next.has(kind)) next.delete(kind);
                    else next.add(kind);
                    return next;
                  })
                }
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'flex-start',
                  gap: 12,
                  padding: 14,
                  backgroundColor: pressed ? t.hover : undefined,
                })}
              >
                <IconTile
                  icon={AlertTriangle}
                  bg={copy.tone === 'err' ? t.err : t.warn}
                  fg={copy.tone === 'err' ? t.statusFg : t.warnOn}
                />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text
                      testID="failure-group-label"
                      style={{ fontFamily: fonts.sans.semibold, fontSize: 15, color: t.text }}
                    >
                      {copy.label}
                    </Text>
                    <Text
                      testID="failure-group-count"
                      style={{
                        paddingHorizontal: 6,
                        borderRadius: 999,
                        overflow: 'hidden',
                        backgroundColor: t.elevated2,
                        fontFamily: fonts.mono.regular,
                        fontSize: 11,
                        color: t.text,
                      }}
                    >
                      {list.length}
                    </Text>
                  </View>
                  <Text
                    style={{
                      marginTop: 2,
                      fontFamily: fonts.sans.regular,
                      fontSize: 13,
                      lineHeight: 18,
                      color: t.textMuted,
                    }}
                  >
                    {admin ? `${copy.why} ${copy.fix}` : copy.why}
                  </Text>
                </View>
                <ChevronDown
                  size={16}
                  color={t.textMuted}
                  style={{ marginTop: 4, transform: [{ rotate: closed ? '-90deg' : '0deg' }] }}
                />
              </Pressable>
              {!closed ? (
                <>
                  {admin ? (
                    <View style={{ paddingHorizontal: 14, paddingBottom: 8 }}>
                      <Pressable
                        testID={`failure-group-retry-${kind}`}
                        accessibilityRole="button"
                        disabled={c.retryAllPending}
                        onPress={() => c.retryRows(list, kind)}
                        style={({ pressed }) => ({
                          alignSelf: 'flex-start',
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 6,
                          height: 36,
                          paddingHorizontal: 12,
                          borderRadius: android ? 18 : 12,
                          borderWidth: 1,
                          borderColor: t.border,
                          backgroundColor: pressed ? t.hover : t.elevated,
                          opacity: c.retryAllPending ? 0.6 : 1,
                        })}
                      >
                        <Repeat2 size={16} color={t.text} />
                        <Text
                          style={{ fontFamily: fonts.sans.medium, fontSize: 13, color: t.text }}
                        >
                          {`Search again for ${list.length === 1 ? 'this one' : `these ${list.length}`}`}
                        </Text>
                      </Pressable>
                    </View>
                  ) : null}
                  <View style={{ borderTopWidth: 1, borderTopColor: t.border }}>
                    {list.map((d, i) => (
                      <BlockedItem
                        key={d.id}
                        d={d}
                        now={now}
                        admin={admin}
                        first={i === 0}
                        busy={c.retryBusy(d)}
                        onRetry={() => c.retry.mutate(d)}
                        onRemove={() => c.askRemove([d])}
                      />
                    ))}
                  </View>
                </>
              ) : null}
            </View>
          );
        })}
      </ColumnGrid>
    </View>
  );
}

// ---------------------------------------------------------------- history --

const COLS = { cover: 40, result: 110, when: 88 };

/** The aligned history table, grouped by day (compact rows below `twoPane`). */
export function HistoryView({ c, twoPane }: { c: ActivityController; twoPane: boolean }) {
  const t = useTokens();
  const { b, now } = c;
  if (b.history.length === 0) {
    return (
      <EmptyBlock
        icon={CheckCircle2}
        title="No history yet"
        body="Every import is listed here with the release it came from."
      />
    );
  }
  const head = [
    ['Title', { flex: 1.4 }],
    ['Result', { width: COLS.result }],
    ['Release', { flex: 2 }],
  ] as const;
  return (
    <View>
      {twoPane ? (
        <View
          style={{
            flexDirection: 'row',
            gap: 16,
            paddingHorizontal: 12,
            paddingBottom: 8,
          }}
        >
          <View style={{ width: COLS.cover }} />
          {head.map(([label, style]) => (
            <Text key={label} style={[text.monoSm, { color: t.textMuted, ...style }]}>
              {label.toUpperCase()}
            </Text>
          ))}
          <Text style={[text.monoSm, { color: t.textMuted, width: COLS.when, textAlign: 'right' }]}>
            WHEN
          </Text>
        </View>
      ) : null}
      {historyDays(b.history, now).map(({ day, rows: list }) => (
        <View key={day} style={{ marginBottom: 12 }}>
          <Text
            style={[
              text.eyebrow,
              { color: t.textMuted, paddingHorizontal: 12, paddingVertical: 8 },
            ]}
          >
            {day}
          </Text>
          <View
            style={{
              borderRadius: 16,
              borderWidth: 1,
              borderColor: t.border,
              backgroundColor: t.surface,
              overflow: 'hidden',
            }}
          >
            {list.map((d, i) =>
              twoPane ? (
                <HistoryTableRow key={d.id} d={d} first={i === 0} />
              ) : (
                <HistoryItem key={d.id} d={d} first={i === 0} />
              ),
            )}
          </View>
        </View>
      ))}
    </View>
  );
}

function HistoryTableRow({ d, first }: { d: Download; first: boolean }) {
  const t = useTokens();
  const superseded = d.status === 'superseded';
  const imported = d.status === 'imported' || d.status === 'completed';
  const at = historyTime(d);
  const mono = { fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted };
  return (
    <View
      testID={`history-row-${d.id}`}
      accessible
      accessibilityLabel={`${downloadTitle(d)}, ${superseded ? 'replaced' : imported ? 'imported' : d.status}`}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 16,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderTopWidth: first ? 0 : 1,
        borderTopColor: t.border,
        opacity: superseded ? 0.6 : 1,
      }}
    >
      <View style={{ width: COLS.cover }}>
        <RowCover d={d} width={COLS.cover} height={56} />
      </View>
      <View style={{ flex: 1.4, minWidth: 0 }}>
        <Text
          numberOfLines={1}
          style={{ fontFamily: fonts.sans.semibold, fontSize: 14.5, color: t.text }}
        >
          {downloadTitle(d)}
        </Text>
        <View style={{ marginTop: 4, flexDirection: 'row' }}>
          {d.series?.contentType ? <TypePill type={d.series.contentType} size="xs" /> : null}
        </View>
      </View>
      <View style={{ width: COLS.result }}>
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
      <Text numberOfLines={1} style={[mono, { flex: 2 }]}>
        {historyNote(d)}
      </Text>
      <View style={{ width: COLS.when, alignItems: 'flex-end' }}>
        <Text style={mono}>{Number.isFinite(at) ? clockTime(at) : ''}</Text>
        {d.release?.indexerName ? <Text style={mono}>{d.release.indexerName}</Text> : null}
      </View>
    </View>
  );
}

// ------------------------------------------------------------------ tasks --

/** Task cards in two columns (one below `twoPane`). */
export function TasksView({ c, twoPane }: { c: ActivityController; twoPane: boolean }) {
  return (
    <ColumnGrid cols={twoPane ? 2 : 1}>
      {c.jobs.map((j) => (
        <TaskItem key={j.id} job={j} now={c.now} />
      ))}
    </ColumnGrid>
  );
}
