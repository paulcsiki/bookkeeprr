import { Pressable, Text, View } from 'react-native';
import { ArrowUpRight, Gauge, Pause, Play, Trash2 } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { AdaptiveSheet, Button, Eyebrow, Sheet, SheetHeader, Toggle } from '@/components/kit';
import { useLayout } from '@/responsive/useLayout';
import type { Download } from '@/api/schemas';
import { downloadTitle, formatBytes } from './activityMeta';
import {
  QUEUE_LABEL,
  canPause,
  canRemoveQueued,
  clientName,
  isSuwayomi,
  queuePct,
  queueState,
  relativeTime,
} from './model';

function SheetBody({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  // The tablet sheets pad their own body.
  const { isTablet } = useLayout();
  return (
    <View
      style={
        isTablet
          ? undefined
          : { paddingHorizontal: 20, paddingBottom: Math.max(insets.bottom, 12) + 4 }
      }
    >
      {children}
    </View>
  );
}

/** Status, progress, source and added facts of a queue row (detail sheet and tablet pane). */
export function downloadFacts(d: Download, now: number): [string, string][] {
  const state = queueState(d, now);
  return [
    ['Status', QUEUE_LABEL[state]],
    [
      'Progress',
      d.sizeBytes != null
        ? `${queuePct(d, now)}% of ${formatBytes(d.sizeBytes)}`
        : `${queuePct(d, now)}%`,
    ],
    [
      'Source',
      isSuwayomi(d)
        ? `Suwayomi${d.suwayomiSourceName ? ` · ${d.suwayomiSourceName}` : ''}`
        : (d.release?.indexerName ?? clientName(d.client)) +
          (d.release?.indexerKind === 'manual' ? ' · manual' : ''),
    ],
    ['Added', relativeTime(d.addedAt, now)],
  ];
}

/** Tap a queue row: facts plus the actions the role allows (mock queue item sheet). */
export function DownloadDetailSheet({
  d,
  now,
  admin,
  onClose,
  onTogglePause,
  onImport,
  onOpenSeries,
  onRemove,
}: {
  d: Download | null;
  now: number;
  admin: boolean;
  onClose: () => void;
  onTogglePause: (d: Download) => void;
  onImport: (d: Download) => void;
  onOpenSeries: (d: Download) => void;
  onRemove: (d: Download) => void;
}) {
  const t = useTokens();
  const state = d ? queueState(d, now) : 'queued';
  const facts = d ? downloadFacts(d, now) : [];
  return (
    <AdaptiveSheet
      open={!!d}
      onClose={onClose}
      label="Download"
      title={d ? downloadTitle(d) : ''}
      testID="queue-detail-sheet"
    >
      {d ? (
        <>
          <SheetBody>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {facts.map(([k, v]) => (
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
                    style={{
                      marginTop: 4,
                      fontFamily: fonts.sans.regular,
                      fontSize: 14,
                      color: t.text,
                    }}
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
                <Text
                  style={{ flex: 1, fontFamily: fonts.sans.regular, fontSize: 13, color: t.warn }}
                >
                  No data and 0 seeders. If it stays stuck, bookkeeprr gives up and searches again.
                </Text>
              </View>
            ) : null}
            <View style={{ gap: 10, marginTop: 16 }}>
              {admin && state === 'waiting' ? (
                <Button
                  label="Import now"
                  size="lg"
                  testID="queue-detail-import"
                  onPress={() => onImport(d)}
                />
              ) : null}
              {admin && canPause(d, now) ? (
                <Button
                  label={state === 'paused' ? 'Resume' : 'Pause'}
                  icon={state === 'paused' ? Play : Pause}
                  variant="secondary"
                  size="lg"
                  testID="queue-detail-pause"
                  onPress={() => onTogglePause(d)}
                />
              ) : null}
              {admin && isSuwayomi(d) ? (
                <Text
                  style={{
                    textAlign: 'center',
                    fontFamily: fonts.sans.regular,
                    fontSize: 12.5,
                    color: t.textMuted,
                  }}
                >
                  {"Suwayomi chapters can't be paused."}
                </Text>
              ) : null}
              {d.series ? (
                <Button
                  label="Open series"
                  icon={ArrowUpRight}
                  variant="secondary"
                  size="lg"
                  testID="queue-detail-open-series"
                  onPress={() => onOpenSeries(d)}
                />
              ) : null}
              {admin && canRemoveQueued(state) ? (
                <Pressable
                  testID="queue-detail-remove"
                  accessibilityRole="button"
                  onPress={() => onRemove(d)}
                  style={{
                    height: 52,
                    flexDirection: 'row',
                    gap: 8,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Trash2 size={18} color={t.err} />
                  <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 16, color: t.err }}>
                    Remove download
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </SheetBody>
        </>
      ) : null}
    </AdaptiveSheet>
  );
}

/** "Remove X?" with the "Also delete downloaded files" switch (mock remove confirm). */
export function RemoveSheet({
  title,
  deleteFiles,
  onDeleteFiles,
  onConfirm,
  onClose,
}: {
  title: string | null;
  deleteFiles: boolean;
  onDeleteFiles: (v: boolean) => void;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const t = useTokens();
  return (
    <Sheet open={title !== null} onClose={onClose} label="Remove download" testID="remove-sheet">
      {title !== null ? (
        <>
          <SheetHeader title={`Remove ${title}?`} onClose={onClose} />
          <SheetBody>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'flex-start',
                gap: 12,
                padding: 14,
                borderRadius: 16,
                borderWidth: 1,
                borderColor: t.border,
                backgroundColor: t.elevated,
              }}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: fonts.sans.medium, fontSize: 15, color: t.text }}>
                  Also delete downloaded files
                </Text>
                <Text
                  style={{
                    fontFamily: fonts.sans.regular,
                    fontSize: 13,
                    color: t.textMuted,
                    marginTop: 2,
                  }}
                >
                  {deleteFiles
                    ? 'The torrent and its partial files are removed from the download client.'
                    : 'The torrent stays in the download client; bookkeeprr just stops tracking it.'}
                </Text>
              </View>
              <Toggle
                on={deleteFiles}
                onChange={onDeleteFiles}
                accessibilityLabel="Also delete downloaded files"
                testID="remove-delete-files"
              />
            </View>
            <Button
              label="Remove"
              variant="danger"
              size="lg"
              testID="remove-confirm"
              onPress={onConfirm}
              style={{ marginTop: 16 }}
            />
          </SheetBody>
        </>
      ) : null}
    </Sheet>
  );
}

/** Destructive confirm with a title, a line of copy and one red button. */
export function ConfirmSheet({
  open,
  title,
  sub,
  confirmLabel,
  onConfirm,
  onClose,
  testID,
}: {
  open: boolean;
  title: string;
  sub: string;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
  testID: string;
}) {
  return (
    <Sheet open={open} onClose={onClose} label={title} testID={`${testID}-sheet`}>
      <SheetHeader title={title} sub={sub} onClose={onClose} />
      <SheetBody>
        <Button
          label={confirmLabel}
          variant="danger"
          size="lg"
          testID={`${testID}-confirm`}
          onPress={onConfirm}
        />
      </SheetBody>
    </Sheet>
  );
}
