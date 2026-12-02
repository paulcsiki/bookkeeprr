// Building blocks of the Downloads manager (MagicPath "Mobile - Downloads on
// this phone"): storage card, series group card with its item rows, and the
// "How downloads work" switches. The screen owns all state.

import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import {
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Headphones,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  Wifi,
  type LucideIcon,
} from 'lucide-react-native';
import type { ContentType } from '@/api/schemas';
import {
  Cover,
  ProgressBar,
  SwipeRow,
  Toggle,
  TypePill,
  typeColor,
  useDeviceNoun,
  useIsTabletDevice,
  useKitPlatform,
} from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { TRANSPARENT } from '@/theme/color';
import { fonts, text } from '@/theme/typography';
import type { Tokens } from '@/theme/tokens';
import {
  fmtBytes,
  groupProgress,
  type DownloadGroup,
  type DownloadUnit,
  type PickState,
  type StorageSummary,
  type UnitState,
} from './model';
import { downloadFailCopy, skippedPagesCopy } from './offlineSupport';

/** testID-safe id (`s:1` -> `s-1`, `page:file:2` -> `page-file-2`). */
export const tid = (s: string) => s.replace(/[^A-Za-z0-9_-]+/g, '-');

const TYPES: ContentType[] = ['manga', 'comic', 'novel', 'ebook', 'audio'];

/* ---------- storage ---------- */

export function StorageCard({
  summary,
  freeBytes,
  device,
}: {
  summary: StorageSummary;
  freeBytes: number | null;
  /** Tablet copy: "Used on this iPad" eyebrow and a plain "N free". Phone omits it. */
  device?: string | undefined;
}) {
  const t = useTokens();
  const noun = useDeviceNoun().replace(/^this /, '');
  const freeShare = freeBytes != null && freeBytes > 0 ? freeBytes / 6 : 0;
  const barTotal = summary.usedBytes + freeShare;
  return (
    <View
      testID="downloads-storage"
      style={{
        marginTop: device ? 0 : 16,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.surface,
        padding: 16,
      }}
    >
      {device ? (
        <Text testID="downloads-storage-eyebrow" style={[text.eyebrow, { color: t.textMuted }]}>
          {`Used on ${device}`}
        </Text>
      ) : null}
      <View
        style={{
          marginTop: device ? 4 : 0,
          flexDirection: 'row',
          alignItems: 'baseline',
          justifyContent: 'space-between',
        }}
      >
        <Text
          testID="downloads-storage-used"
          style={{ fontFamily: fonts.display.semibold, fontSize: 24, color: t.text }}
        >
          {fmtBytes(summary.usedBytes)}
        </Text>
        {freeBytes != null ? (
          <Text style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: t.textMuted }}>
            {device ? `${fmtBytes(freeBytes)} free` : `${fmtBytes(freeBytes)} free on ${noun}`}
          </Text>
        ) : null}
      </View>
      <View
        style={{
          marginTop: 10,
          height: 10,
          flexDirection: 'row',
          gap: 2,
          overflow: 'hidden',
          borderRadius: 999,
          backgroundColor: t.elevated2,
        }}
      >
        {TYPES.map((ty) =>
          summary.byType[ty] > 0 ? (
            <View
              key={ty}
              testID={`downloads-storage-${ty}`}
              // At least 2% of the bar so a small download still shows.
              style={{
                flex: Math.max(summary.byType[ty], barTotal * 0.02),
                backgroundColor: typeColor(t, ty),
              }}
            />
          ) : null,
        )}
        {/* Free space, scaled down so the used share stays readable (mock). */}
        {freeShare > 0 ? <View style={{ flex: freeShare }} /> : null}
      </View>
      <Text
        style={{ marginTop: 8, fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted }}
      >
        {`${summary.titles} ${summary.titles === 1 ? 'title' : 'titles'} · ${summary.files} ${
          summary.files === 1 ? 'file' : 'files'
        } · ${summary.inProgress} in progress`}
      </Text>
    </View>
  );
}

/* ---------- item state ---------- */

function stateLine(
  t: Tokens,
  s: UnitState,
  tablet?: boolean | undefined,
  device = 'this phone',
): { label: string; tone: string } {
  switch (s) {
    case 'done':
      return { label: tablet ? 'On this device' : `On ${device}`, tone: t.ok };
    case 'downloading':
      return { label: 'Downloading', tone: t.info };
    case 'paused':
      return { label: 'Paused · resumes where it stopped', tone: t.textMuted };
    case 'waiting-wifi':
      return { label: 'Waiting for Wi-Fi', tone: t.warn };
    case 'queued':
      return { label: 'Queued', tone: t.textMuted };
    case 'failed':
      return { label: "Couldn't finish", tone: t.err };
  }
}

const GROUP_STATE_LABEL: Record<Exclude<UnitState, 'done'>, string> = {
  downloading: 'Downloading',
  queued: 'Queued',
  'waiting-wifi': 'Waiting for Wi-Fi',
  paused: 'Paused',
  failed: "Couldn't finish",
};

/** Collapsed title row progress: state label, percentage and a bar (spinner when the total is unknown). */
function GroupProgressLine({ group }: { group: DownloadGroup }) {
  const t = useTokens();
  const p = groupProgress(group);
  if (!p) return null;
  const tone =
    p.state === 'downloading'
      ? t.info
      : p.state === 'failed'
        ? t.err
        : p.state === 'waiting-wifi'
          ? t.warn
          : t.textMuted;
  const barTone =
    p.state === 'downloading'
      ? 'info'
      : p.state === 'failed'
        ? 'err'
        : p.state === 'waiting-wifi'
          ? 'warn'
          : 'neutral';
  const gid = tid(group.id);
  return (
    <View testID={`download-group-progress-${gid}`} style={{ marginTop: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {p.pct === null && p.state === 'downloading' ? (
          <ActivityIndicator size="small" color={t.info} style={{ height: 12, width: 12 }} />
        ) : null}
        <Text
          testID={`download-group-state-${gid}`}
          numberOfLines={1}
          style={{ fontFamily: fonts.mono.regular, fontSize: 11, color: tone }}
        >
          {`${GROUP_STATE_LABEL[p.state]}${p.pct !== null ? ` · ${p.pct}%` : ''}`}
        </Text>
      </View>
      {p.pct !== null ? (
        <ProgressBar
          pct={p.pct}
          tone={barTone}
          testID={`download-group-bar-${gid}`}
          style={{ marginTop: 4 }}
        />
      ) : null}
    </View>
  );
}

/** Round 40px action on an item row. */
function RowAction({
  icon: Icon,
  label,
  onPress,
  testID,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  testID: string;
}) {
  const t = useTokens();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => ({
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? t.hover : t.elevated,
      })}
    >
      <Icon size={16} color={t.text} />
    </Pressable>
  );
}

function CheckCircle({
  state,
  label,
  testID,
}: {
  state: PickState;
  label: string;
  testID?: string;
}) {
  const t = useTokens();
  const on = state !== 'none';
  return (
    <View
      testID={testID}
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked: state === 'all' ? true : state === 'some' ? 'mixed' : false }}
      style={{
        width: 24,
        height: 24,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: on ? t.primary : t.input,
        backgroundColor: on ? t.primary : TRANSPARENT,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {state === 'all' ? (
        <Check size={14} color={t.primaryFg} strokeWidth={3.5} />
      ) : state === 'some' ? (
        <View style={{ width: 10, height: 2, borderRadius: 1, backgroundColor: t.primaryFg }} />
      ) : null}
    </View>
  );
}

/**
 * iOS: the kit SwipeRow (swipe left to remove). Android has no swipe and the
 * row's own Pressable handles the long-press; wrapping it in SwipeRow's second
 * Pressable swallowed the long-press on a device, so render a plain View.
 */
function RemovableRow(props: {
  children: ReactNode;
  onRemove: () => void;
  label?: string;
  onLongPress?: () => void;
  disabled?: boolean;
  testID: string;
}) {
  const android = useKitPlatform() === 'android';
  if (android) return <View testID={props.testID}>{props.children}</View>;
  return <SwipeRow {...props} />;
}

/* ---------- group ---------- */

export interface GroupHandlers {
  onToggleOpen: () => void;
  onToggleGroup: () => void;
  onToggleUnit: (u: DownloadUnit) => void;
  /** Android long-press: enter selection with these keys. */
  onSelect: (keys: string[]) => void;
  onRemoveGroup: () => void;
  onRemoveUnit: (u: DownloadUnit) => void;
  onOpen: (u: DownloadUnit) => void;
  onPause: (u: DownloadUnit) => void;
  onResume: (u: DownloadUnit) => void;
  onRetry: (u: DownloadUnit) => void;
  onDownloadRest: () => void;
}

export function DownloadGroupCard({
  group: g,
  open,
  selecting,
  pickState,
  picked,
  finished,
  remaining,
  online,
  h,
  tablet,
}: {
  group: DownloadGroup;
  open: boolean;
  selecting: boolean;
  pickState: PickState;
  picked: ReadonlySet<string>;
  /** Readable keys the server says are finished (online only). */
  finished: ReadonlySet<string>;
  /** Owned items of this series not on the phone (online only). */
  remaining: number;
  online: boolean;
  h: GroupHandlers;
  /** Tablet copy ("On this device"). */
  tablet?: boolean | undefined;
}) {
  const t = useTokens();
  const android = useKitPlatform() === 'android';
  const tabletDevice = useIsTabletDevice();
  const deviceNoun = useDeviceNoun();
  const gid = tid(g.id);
  const done = g.units.filter((u) => u.state === 'done').length;
  const audio = g.type === 'audio';
  const Chevron = open ? ChevronUp : ChevronDown;

  return (
    <View
      testID={`download-group-${gid}`}
      style={{
        overflow: 'hidden',
        borderRadius: 16,
        borderWidth: 1,
        borderColor: pickState === 'all' ? t.primary : t.border,
        backgroundColor: t.surface,
      }}
    >
      <RemovableRow
        testID={`download-group-swipe-${gid}`}
        disabled={selecting}
        label="Remove all"
        onRemove={h.onRemoveGroup}
        onLongPress={() => h.onSelect(g.units.map((u) => u.key))}
      >
        <Pressable
          testID={`download-group-toggle-${gid}`}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={g.title}
          onPress={selecting ? h.onToggleGroup : h.onToggleOpen}
          // Stays defined while selecting: Pressability only suppresses the
          // release's onPress after a long press if onLongPress still exists,
          // and selection mode re-renders this row mid-press.
          onLongPress={
            android
              ? () => {
                  if (!selecting) h.onSelect(g.units.map((u) => u.key));
                }
              : undefined
          }
          delayLongPress={500}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 }}
        >
          {selecting ? (
            <CheckCircle
              state={pickState}
              label={`Select all of ${g.title}`}
              testID={`download-group-check-${gid}`}
            />
          ) : null}
          <View style={{ width: 44, height: 64 }}>
            <Cover uri={g.coverUrl} title={g.title} type={g.type} size="sm" radius={6} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text
              numberOfLines={1}
              style={{ fontFamily: fonts.sans.semibold, fontSize: 15, color: t.text }}
            >
              {g.title}
            </Text>
            <View style={{ marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <TypePill type={g.type} size="xs" />
              <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted }}>
                {`${done}/${g.units.length} · ${fmtBytes(g.bytes)}`}
              </Text>
            </View>
            <GroupProgressLine group={g} />
          </View>
          {!selecting ? <Chevron size={16} color={t.textMuted} /> : null}
        </Pressable>
      </RemovableRow>

      {open ? (
        <View style={{ borderTopWidth: 1, borderTopColor: t.border }}>
          {g.units.map((u, i) => {
            const s = stateLine(t, u.state, tablet || tabletDevice, deviceNoun);
            const ukey = tid(u.key);
            const on = picked.has(u.key);
            const showPct =
              u.state !== 'done' && u.pct !== undefined && (u.pct > 0 || u.state === 'downloading');
            return (
              <View
                key={u.key}
                style={{ borderTopWidth: i === 0 ? 0 : 1, borderTopColor: t.border }}
              >
                <RemovableRow
                  testID={`download-unit-swipe-${ukey}`}
                  disabled={selecting}
                  onRemove={() => h.onRemoveUnit(u)}
                  onLongPress={() => h.onSelect([u.key])}
                >
                  <Pressable
                    testID={`download-unit-${ukey}`}
                    onPress={selecting ? () => h.onToggleUnit(u) : undefined}
                    onLongPress={
                      android
                        ? () => {
                            if (!selecting) h.onSelect([u.key]);
                          }
                        : undefined
                    }
                    delayLongPress={500}
                    style={{
                      minHeight: 56,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 12,
                      paddingHorizontal: 14,
                      paddingVertical: 8,
                    }}
                  >
                    {selecting ? (
                      <CheckCircle state={on ? 'all' : 'none'} label={`Select ${u.label}`} />
                    ) : null}
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text
                          numberOfLines={1}
                          style={{
                            flexShrink: 1,
                            fontFamily: fonts.sans.regular,
                            fontSize: 14.5,
                            color: t.text,
                          }}
                        >
                          {u.label}
                        </Text>
                        {finished.has(u.readableKey) ? (
                          <View
                            testID={`download-unit-finished-${ukey}`}
                            accessible
                            accessibilityLabel={audio ? 'Listened' : 'Finished'}
                          >
                            <CheckCircle2 size={14} color={t.ok} />
                          </View>
                        ) : null}
                      </View>
                      <View
                        style={{ marginTop: 2, flexDirection: 'row', alignItems: 'center', gap: 6 }}
                      >
                        {u.state === 'downloading' ? (
                          <ActivityIndicator
                            size="small"
                            color={t.info}
                            style={{ height: 12, width: 12 }}
                          />
                        ) : null}
                        <Text
                          testID={`download-unit-state-${ukey}`}
                          numberOfLines={1}
                          style={{ flexShrink: 1, fontFamily: fonts.mono.regular, fontSize: 11 }}
                        >
                          <Text style={{ color: s.tone }}>
                            {`${s.label}${showPct ? ` · ${u.pct}%` : ''}`}
                          </Text>
                          <Text style={{ color: t.textMuted }}>{` · ${fmtBytes(u.bytes)}`}</Text>
                        </Text>
                      </View>
                      {u.state === 'done' && u.skippedPages ? (
                        <Text
                          testID={`download-unit-skipped-${ukey}`}
                          numberOfLines={2}
                          style={{
                            marginTop: 2,
                            fontFamily: fonts.sans.regular,
                            fontSize: 12,
                            color: t.textMuted,
                          }}
                        >
                          {skippedPagesCopy(u.skippedPages)}
                        </Text>
                      ) : null}
                      {(u.state === 'paused' || u.state === 'failed') &&
                      downloadFailCopy(u.failReason) ? (
                        <Text
                          testID={`download-unit-reason-${ukey}`}
                          numberOfLines={2}
                          style={{
                            marginTop: 2,
                            fontFamily: fonts.sans.regular,
                            fontSize: 12,
                            color: u.state === 'failed' ? t.err : t.textMuted,
                          }}
                        >
                          {downloadFailCopy(u.failReason)}
                        </Text>
                      ) : null}
                      {showPct ? (
                        <View
                          style={{
                            marginTop: 4,
                            height: 4,
                            borderRadius: 2,
                            overflow: 'hidden',
                            backgroundColor: t.elevated2,
                          }}
                        >
                          <View
                            style={{
                              height: 4,
                              width: `${Math.min(100, Math.max(0, u.pct ?? 0))}%`,
                              borderRadius: 2,
                              backgroundColor: u.state === 'downloading' ? t.info : t.textMuted,
                            }}
                          />
                        </View>
                      ) : null}
                    </View>
                    {selecting ? null : u.state === 'done' ? (
                      <RowAction
                        icon={audio ? Headphones : BookOpen}
                        label={`Open ${u.label}`}
                        onPress={() => h.onOpen(u)}
                        testID={`download-unit-open-${ukey}`}
                      />
                    ) : u.state === 'downloading' || u.state === 'queued' ? (
                      <RowAction
                        icon={Pause}
                        label={`Pause ${u.label}`}
                        onPress={() => h.onPause(u)}
                        testID={`download-unit-pause-${ukey}`}
                      />
                    ) : u.state === 'paused' || u.state === 'waiting-wifi' ? (
                      <RowAction
                        icon={Play}
                        label={`Resume ${u.label}`}
                        onPress={() => h.onResume(u)}
                        testID={`download-unit-resume-${ukey}`}
                      />
                    ) : (
                      <RowAction
                        icon={RotateCcw}
                        label={`Retry ${u.label}`}
                        onPress={() => h.onRetry(u)}
                        testID={`download-unit-retry-${ukey}`}
                      />
                    )}
                  </Pressable>
                </RemovableRow>
              </View>
            );
          })}
          {online && remaining > 0 && !selecting ? (
            <View style={{ borderTopWidth: 1, borderTopColor: t.border, padding: 10 }}>
              <Pressable
                testID={`download-rest-${gid}`}
                accessibilityRole="button"
                onPress={h.onDownloadRest}
                style={({ pressed }) => ({
                  height: 40,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderStyle: 'dashed',
                  borderColor: t.border,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 8,
                  backgroundColor: pressed ? t.hover : TRANSPARENT,
                })}
              >
                <Download size={16} color={t.text} />
                <Text style={{ fontFamily: fonts.sans.medium, fontSize: 13.5, color: t.text }}>
                  {`Download rest of series · ${remaining}`}
                </Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/* ---------- settings ---------- */

export function DownloadSettingsList({
  wifiOnly,
  autoNext,
  autoRemove,
  onWifiOnly,
  onAutoNext,
  onAutoRemove,
}: {
  wifiOnly: boolean;
  autoNext: boolean;
  autoRemove: boolean;
  onWifiOnly: (v: boolean) => void;
  onAutoNext: (v: boolean) => void;
  onAutoRemove: (v: boolean) => void;
}) {
  const t = useTokens();
  const rows: [string, string, boolean, (v: boolean) => void, LucideIcon, string][] = [
    [
      'Wi-Fi only',
      'Large files wait for Wi-Fi. Pausing keeps what is already downloaded.',
      wifiOnly,
      onWifiOnly,
      Wifi,
      'toggle-wifi-only',
    ],
    [
      'Download the next one',
      'When you finish a volume or issue, the next unread one downloads.',
      autoNext,
      onAutoNext,
      Download,
      'toggle-auto-next',
    ],
    [
      'Remove when finished',
      'Frees space once you finish reading or listening.',
      autoRemove,
      onAutoRemove,
      Trash2,
      'toggle-auto-remove',
    ],
  ];
  return (
    <View
      style={{
        overflow: 'hidden',
        borderRadius: 16,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.surface,
      }}
    >
      {rows.map(([title, desc, on, set, Icon, id], i) => (
        <View
          key={title}
          style={{
            flexDirection: 'row',
            alignItems: 'flex-start',
            gap: 12,
            padding: 14,
            borderTopWidth: i === 0 ? 0 : 1,
            borderTopColor: t.border,
          }}
        >
          <View style={{ paddingTop: 2 }}>
            <Icon size={18} color={t.textMuted} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontFamily: fonts.sans.medium, fontSize: 15, color: t.text }}>
              {title}
            </Text>
            <Text style={[text.bodySm, { color: t.textMuted }]}>{desc}</Text>
          </View>
          <Toggle on={on} onChange={set} testID={id} accessibilityLabel={title} />
        </View>
      ))}
    </View>
  );
}
