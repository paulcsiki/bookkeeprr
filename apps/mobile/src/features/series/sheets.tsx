// The smaller series sheets: add a download (magnet), organize files, delete,
// download to this phone, per-volume actions and the iOS More action sheet.
import { useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, Text, TextInput, View } from 'react-native';
import {
  ArrowRight,
  BookOpen,
  Check,
  Download,
  FileText,
  FileUp,
  Folder,
  FolderInput,
  History,
  Magnet,
  RefreshCw,
  Search,
  Settings2,
  Trash2,
  Wand2,
} from 'lucide-react-native';
import {
  ActionList,
  AdaptiveSheet,
  Button,
  Cover,
  DropMenu,
  Sheet,
  SheetHeader,
  TabletDialog,
  Toggle,
  useDeviceNoun,
  useKitPlatform,
  type MenuItem,
} from '@/components/kit';
import { useLayout } from '@/responsive/useLayout';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { SeriesChapter, SeriesDetail, Volume } from '@/api/schemas';
import {
  manualGrabErrorMessage,
  useManualGrab,
  type ManualGrabVars,
} from '@/api/hooks/useManualGrab';
import { pickTorrentFile } from '@/lib/pickTorrentFile';
import { useOnlineGate } from '@/features/system/online';
import {
  grabConflictDownloadId,
  useApplyRename,
  useDeleteSeries,
  useRenamePlan,
} from '@/api/hooks/useSeriesDetail';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { hueFromString } from '@/theme/color';
import {
  fileFacts,
  fmtEta,
  fmtSpeed,
  liveCaption,
  livePct,
  unitsFor,
  volumeLiveState,
  type AcquiredUnit,
} from './model';
import { Hint } from './parts';

const MAGNET_RE = /btih:[a-z0-9]{20,}/i;

/** Wait for a closing sheet before presenting the next one (iOS). */
export const MODAL_HANDOFF_MS = 320;

/** Full-width 52px primary (or danger) button used at the foot of sheets. */
export function SheetPrimary({
  label,
  onPress,
  disabled,
  danger,
  busy,
  testID,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean | undefined;
  danger?: boolean | undefined;
  busy?: boolean | undefined;
  testID?: string | undefined;
}) {
  const t = useTokens();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      disabled={disabled}
      onPress={onPress}
      style={{
        height: 52,
        borderRadius: 16,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        backgroundColor: danger ? t.err : t.primary,
        opacity: disabled ? 0.4 : 1,
      }}
    >
      {busy ? <ActivityIndicator size="small" color={danger ? t.statusFg : t.primaryFg} /> : null}
      <Text
        style={{
          fontFamily: fonts.sans.semibold,
          fontSize: 16,
          color: danger ? t.statusFg : t.primaryFg,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/* ---------- magnet ---------- */

export function MagnetSheet({
  open,
  onClose,
  seriesId,
  onDone,
  onViewDownloads,
}: {
  open: boolean;
  onClose: () => void;
  seriesId: number;
  onDone: () => void;
  /** "View download" on a duplicate: Activity filtered to this series. */
  onViewDownloads?: () => void;
}) {
  const t = useTokens();
  // The tablet sheet pads its own body; the phone sheet's children pad themselves.
  const pad = useLayout().isTablet ? 0 : 20;
  const [m, setM] = useState('');
  const grab = useManualGrab();
  const [error, setError] = useState<string | null>(null);
  // The download a 409 names (`downloadId`): the torrent is already tracked.
  const [conflict, setConflict] = useState<number | null>(null);
  const { gate } = useOnlineGate();
  const bad = m.length > 0 && !MAGNET_RE.test(m);
  const send = (vars: ManualGrabVars) => {
    setError(null);
    setConflict(null);
    grab.mutate(vars, {
      onSuccess: () => {
        setM('');
        onDone();
      },
      onError: (err) => {
        setError(manualGrabErrorMessage(err));
        setConflict(grabConflictDownloadId(err));
      },
    });
  };
  const submit = gate(() => {
    // Drop the keyboard first so the sheet can slide away cleanly.
    Keyboard.dismiss();
    send({ seriesId, magnet: m.trim() });
  });
  // Private trackers often hand out only a .torrent file: pick one and upload it.
  const upload = gate(() => {
    Keyboard.dismiss();
    setError(null);
    void pickTorrentFile().then((r) => {
      if (r.kind === 'picked') send({ seriesId, torrent: r.file });
      else if (r.kind === 'error') setError(r.message);
    });
  });
  return (
    <AdaptiveSheet
      open={open}
      onClose={onClose}
      label="Add a download"
      title="Add a download"
      sub="Paste a magnet link or upload a .torrent file."
      testID="manual-grab-sheet"
      avoidKeyboard
    >
      <View style={{ paddingHorizontal: pad, paddingBottom: 8 }}>
        <View
          style={{
            minHeight: 52,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            paddingHorizontal: 12,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: bad || error ? t.err : t.input,
            backgroundColor: t.sunken,
          }}
        >
          <Magnet size={16} color={t.textMuted} />
          <TextInput
            disableFullscreenUI
            testID="input-magnet"
            accessibilityLabel="Magnet link"
            value={m}
            onChangeText={setM}
            placeholder="magnet:?xt=urn:btih:..."
            placeholderTextColor={t.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            style={{
              flex: 1,
              fontFamily: fonts.mono.regular,
              fontSize: 14,
              color: t.text,
              paddingVertical: 12,
            }}
          />
        </View>
        {bad ? (
          <Text
            style={{ marginTop: 8, fontFamily: fonts.sans.regular, fontSize: 13, color: t.err }}
          >
            That doesn’t look like a magnet link (no btih hash).
          </Text>
        ) : null}
        {error ? (
          <Text
            testID="manual-grab-error"
            style={{ marginTop: 8, fontFamily: fonts.sans.regular, fontSize: 13, color: t.err }}
          >
            {error}
          </Text>
        ) : null}
        {error && conflict !== null && onViewDownloads ? (
          <Pressable
            testID="manual-grab-view-download"
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => {
              onClose();
              onViewDownloads();
            }}
            style={{ marginTop: 6, alignSelf: 'flex-start' }}
          >
            <Text style={{ fontFamily: fonts.sans.medium, fontSize: 13, color: t.primary }}>
              View download
            </Text>
          </Pressable>
        ) : null}
        <View style={{ marginTop: 16 }}>
          <SheetPrimary
            testID="manual-grab-submit"
            label={grab.isPending ? 'Adding' : 'Add to downloads'}
            busy={grab.isPending}
            disabled={!m || bad || grab.isPending}
            onPress={submit}
          />
        </View>
        <View style={{ marginTop: 10 }}>
          <Button
            testID="manual-grab-torrent"
            label="Upload a .torrent file"
            icon={FileUp}
            variant="secondary"
            size="lg"
            disabled={grab.isPending}
            onPress={upload}
          />
        </View>
      </View>
    </AdaptiveSheet>
  );
}

/* ---------- organize ---------- */

export function OrganizeSheet({
  open,
  onClose,
  seriesId,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  seriesId: number;
  onDone: (renamed: number, errors: number) => void;
}) {
  const t = useTokens();
  const pad = useLayout().isTablet ? 0 : 20;
  const plan = useRenamePlan(seriesId, open);
  const apply = useApplyRename(seriesId);
  const diffs: { kind: 'folder' | 'file'; from: string; to: string }[] = [];
  if (plan.data?.folder.changed) {
    diffs.push({ kind: 'folder', from: plan.data.folder.current, to: plan.data.folder.proposed });
  }
  for (const f of plan.data?.files ?? []) {
    diffs.push({ kind: 'file', from: base(f.currentPath), to: base(f.proposedPath) });
  }
  const count = (plan.data?.files.length ?? 0) + (plan.data?.folder.changed ? 1 : 0);
  return (
    <AdaptiveSheet
      open={open}
      onClose={onClose}
      label="Organize files"
      title="Organize files"
      sub="Rename the folder and files to match your naming templates."
      testID="organize-sheet"
    >
      <View style={{ paddingHorizontal: pad, paddingBottom: 8, gap: 8 }}>
        {plan.isLoading ? (
          <ActivityIndicator color={t.textMuted} />
        ) : plan.isError ? (
          <Hint color={t.err}>Couldn’t work out the renames.</Hint>
        ) : diffs.length === 0 ? (
          <Hint>Everything already matches your naming templates.</Hint>
        ) : (
          diffs.slice(0, 6).map((d, i) => (
            <View
              key={i}
              style={{
                borderRadius: 16,
                borderWidth: 1,
                borderColor: t.border,
                backgroundColor: t.elevated,
                padding: 12,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                {d.kind === 'folder' ? (
                  <Folder size={14} color={t.textMuted} />
                ) : (
                  <FileText size={14} color={t.textMuted} />
                )}
                <Text
                  numberOfLines={1}
                  style={{
                    flex: 1,
                    fontFamily: fonts.mono.regular,
                    fontSize: 12.5,
                    color: t.textMuted,
                    textDecorationLine: 'line-through',
                    textDecorationColor: t.err,
                  }}
                >
                  {d.from}
                </Text>
              </View>
              <View style={{ marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <ArrowRight size={14} color={t.ok} />
                <Text
                  numberOfLines={1}
                  style={{ flex: 1, fontFamily: fonts.mono.regular, fontSize: 12.5, color: t.text }}
                >
                  {d.to}
                </Text>
              </View>
            </View>
          ))
        )}
        {diffs.length > 6 ? <Hint>{`And ${diffs.length - 6} more.`}</Hint> : null}
        <View style={{ marginTop: 8 }}>
          <SheetPrimary
            testID="organize-apply"
            label={
              apply.isPending ? 'Renaming' : `Rename ${count} ${count === 1 ? 'item' : 'items'}`
            }
            busy={apply.isPending}
            disabled={count === 0 || apply.isPending}
            onPress={() =>
              apply.mutate(undefined, {
                onSuccess: (r) => onDone(r.renamed, r.errors.length),
                onError: () => onDone(-1, 1),
              })
            }
          />
        </View>
      </View>
    </AdaptiveSheet>
  );
}

function base(p: string): string {
  return p.split('/').filter(Boolean).pop() ?? p;
}

/* ---------- delete ---------- */

export function DeleteSheet({
  open,
  onClose,
  s,
  onDeleted,
}: {
  open: boolean;
  onClose: () => void;
  s: SeriesDetail;
  onDeleted: (files: boolean) => void;
}) {
  const t = useTokens();
  const [files, setFiles] = useState(false);
  const [typed, setTyped] = useState('');
  const del = useDeleteSeries(s.id);
  const { size } = fileFacts(s);
  const dir = s.currentDir ?? s.rootPath ?? '';
  const { isTablet } = useLayout();
  const confirmDelete = () => {
    Keyboard.dismiss();
    del.mutate(files, { onSuccess: () => onDeleted(files) });
  };
  if (isTablet) {
    // iPad alert / M3 dialog: the same toggle and type-the-title gate.
    return (
      <TabletDialog
        testID="delete"
        open={open}
        onClose={onClose}
        danger
        title="Delete this series?"
        body={
          files
            ? `${size ?? 'Every file'} in ${dir} is removed for good.`
            : 'Files stay where they are. You can import them again later.'
        }
        confirm={files ? 'Delete with files' : 'Delete'}
        confirmDisabled={typed.trim() !== s.title.trim()}
        busy={del.isPending}
        onConfirm={confirmDelete}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 }}>
          <Text style={{ flex: 1, fontFamily: fonts.sans.medium, fontSize: 14.5, color: t.text }}>
            Also delete files from disk
          </Text>
          <Toggle
            testID="delete-files-toggle"
            accessibilityLabel="Also delete files from disk"
            on={files}
            onChange={setFiles}
          />
        </View>
        <TextInput
          disableFullscreenUI
          testID="delete-confirm-input"
          accessibilityLabel="Series title"
          value={typed}
          onChangeText={setTyped}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder={`Type "${s.title}" to confirm`}
          placeholderTextColor={t.textMuted}
          selectionColor={t.err}
          style={{
            marginTop: 12,
            height: 48,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: t.input,
            backgroundColor: t.sunken,
            paddingHorizontal: 14,
            fontFamily: fonts.sans.regular,
            fontSize: 16,
            color: t.text,
          }}
        />
        {del.isError ? (
          <Text
            style={{ marginTop: 8, fontFamily: fonts.sans.regular, fontSize: 13, color: t.err }}
          >
            Couldn’t delete the series. Nothing was removed; try again.
          </Text>
        ) : null}
      </TabletDialog>
    );
  }
  return (
    <Sheet
      open={open}
      onClose={onClose}
      label="Delete series"
      testID="delete-sheet"
      avoidKeyboard
      header={<SheetHeader title="Delete this series?" onClose={onClose} />}
    >
      <View style={{ paddingHorizontal: 20, paddingBottom: 8 }}>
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
              Also delete files from disk
            </Text>
            <Hint>
              {files
                ? `${size ?? 'Every file'} in ${dir} is removed for good.`
                : 'Files stay where they are. You can import them again later.'}
            </Hint>
          </View>
          <Toggle
            testID="delete-files-toggle"
            accessibilityLabel="Also delete files from disk"
            on={files}
            onChange={setFiles}
          />
        </View>
        <Text style={{ marginTop: 16, fontFamily: fonts.sans.medium, fontSize: 14, color: t.text }}>
          {`Type "${s.title}" to confirm`}
        </Text>
        <TextInput
          disableFullscreenUI
          testID="delete-confirm-input"
          accessibilityLabel="Series title"
          value={typed}
          onChangeText={setTyped}
          autoCapitalize="none"
          autoCorrect={false}
          style={{
            marginTop: 8,
            height: 52,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: t.input,
            backgroundColor: t.sunken,
            paddingHorizontal: 16,
            fontFamily: fonts.sans.regular,
            fontSize: 16,
            color: t.text,
          }}
        />
        {del.isError ? (
          <Text
            style={{ marginTop: 8, fontFamily: fonts.sans.regular, fontSize: 13, color: t.err }}
          >
            Couldn’t delete the series. Nothing was removed; try again.
          </Text>
        ) : null}
        <View style={{ marginTop: 16 }}>
          <SheetPrimary
            testID="delete-confirm"
            danger
            label={files ? 'Delete series and files' : 'Delete series'}
            busy={del.isPending}
            disabled={typed.trim() !== s.title.trim() || del.isPending}
            onPress={confirmDelete}
          />
        </View>
      </View>
    </Sheet>
  );
}

/* ---------- download to this phone ---------- */

export type DownloadChoice = {
  label: string;
  hint?: string | undefined;
  volumes: Volume[];
  /** Chapter files to download instead (a manga / comic with no volume file). */
  chapters?: SeriesChapter[];
};

export function DownloadSheet({
  open,
  onClose,
  choices,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  choices: DownloadChoice[];
  onPick: (c: DownloadChoice) => void;
}) {
  const device = useDeviceNoun();
  return (
    <Sheet open={open} onClose={onClose} label={`Download to ${device}`} testID="download-sheet">
      <SheetHeader
        title={`Download to ${device}`}
        sub="Read and listen without a connection. Downloads resume if the network drops."
        onClose={onClose}
      />
      <View style={{ paddingHorizontal: 20, paddingBottom: 8 }}>
        {choices.length === 0 ? (
          <Hint>Nothing on disk to download yet.</Hint>
        ) : (
          <ActionList
            testID="download-choice"
            items={choices.map((c, i) => ({
              id: String(i),
              icon: Download,
              label: c.label,
              hint: c.hint,
              onPress: () => onPick(c),
            }))}
          />
        )}
        <View style={{ marginTop: 12 }}>
          <Hint>Follows your Downloads settings (Wi-Fi only, storage limits).</Hint>
        </View>
      </View>
    </Sheet>
  );
}

/* ---------- one volume ---------- */

/** One-line state of a volume for its action sheet / menu title. */
export function volumeSubline(v: AcquiredUnit<Volume>, audio: boolean): string {
  const st = volumeLiveState(v);
  const live = st !== 'owned' && st !== 'missing' && st !== 'upcoming';
  if (st === 'upcoming') return `Out ${v.publishedAt?.slice(0, 10) ?? 'soon'}`;
  if (st === 'downloading') return `Downloading${livePct(v) != null ? ` ${livePct(v)}%` : ''}`;
  if (live) return liveCaption(st, v);
  if (st === 'missing') return 'Not on disk';
  if (v.read === 'finished') return audio ? 'Listened' : 'Read';
  return v.read === 'reading' ? 'In progress' : 'Unread';
}

export function VolumeSheet({
  v,
  s,
  onClose,
  onRead,
  onToggleRead,
  onDownload,
  onMove,
  online = true,
}: {
  v: AcquiredUnit<Volume> | null;
  s: SeriesDetail;
  onClose: () => void;
  onRead: (v: Volume) => void;
  onToggleRead: (v: Volume) => void;
  onDownload: (v: Volume) => void;
  /** Admin only: move (re-route) the unit's file. Omitted for members. */
  onMove?: ((v: Volume) => void) | undefined;
  /** Offline, Move file is shown disabled with a hint (a disk move is never queued). */
  online?: boolean | undefined;
}) {
  const t = useTokens();
  const device = useDeviceNoun();
  const u = unitsFor(s.contentType);
  const st = v ? volumeLiveState(v) : 'missing';
  const audio = s.contentType === 'audio';
  const speed = v ? fmtSpeed(v.speedBps) : null;
  const eta = v ? fmtEta(v.etaSeconds) : null;
  const sub = v ? volumeSubline(v, audio) : '';
  return (
    <Sheet open={v !== null} onClose={onClose} label={`${u.one} actions`} testID="volume-sheet">
      {v ? (
        <View style={{ paddingHorizontal: 20, paddingBottom: 8 }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              paddingBottom: 16,
              paddingTop: 4,
            }}
          >
            <View style={{ width: 44 }}>
              <Cover
                uri={v.coverUrl ?? s.coverUrl}
                hue={hueFromString(`${s.title}${String(v.number)}`)}
                type={s.contentType}
                radius={6}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 16, color: t.text }}>
                {u.one} {String(v.number)}
              </Text>
              <Text style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: t.textMuted }}>
                {sub}
              </Text>
            </View>
          </View>
          {st === 'owned' ? (
            <ActionList
              testID="volume-action"
              items={[
                {
                  id: 'read',
                  icon: BookOpen,
                  label: v.read === 'reading' ? 'Continue' : audio ? 'Listen' : 'Read',
                  onPress: () => onRead(v),
                },
                {
                  id: 'mark',
                  icon: Check,
                  label: v.read === 'finished' ? 'Mark as unread' : 'Mark as read',
                  onPress: () => onToggleRead(v),
                },
                {
                  id: 'download',
                  icon: Download,
                  label: `Download to ${device}`,
                  onPress: () => onDownload(v),
                },
                ...(onMove ? [moveFileItem(online, () => onMove(v))] : []),
              ]}
            />
          ) : (
            <Hint>
              {st === 'upcoming'
                ? `This ${u.one.toLowerCase()} is not out yet. It will be grabbed when it is, if monitoring allows.`
                : st === 'downloading' || st === 'importing' || st === 'queued'
                  ? [
                      st === 'downloading'
                        ? 'Downloading now. Track it in Activity.'
                        : 'In progress. Track it in Activity.',
                      speed,
                      eta,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : st === 'unmonitored'
                    ? `This ${u.one.toLowerCase()} is not monitored, so it will not be searched.`
                    : `This ${u.one.toLowerCase()} is not on disk.`}
            </Hint>
          )}
        </View>
      ) : null}
    </Sheet>
  );
}

/** The admin "Move file" action (re-route); disabled offline with a hint. */
export function moveFileItem(online: boolean, onPress: () => void): MenuItem {
  return {
    id: 'move',
    icon: FolderInput,
    label: 'Move file',
    hint: online ? undefined : 'Connect to move files',
    disabled: !online,
    onPress,
  };
}

/* ---------- one chapter (long press) ---------- */

export function ChapterSheet({
  c,
  s,
  onClose,
  onRead,
  onMove,
  online = true,
}: {
  c: SeriesChapter | null;
  s: SeriesDetail;
  onClose: () => void;
  onRead: (c: SeriesChapter) => void;
  onMove?: ((c: SeriesChapter) => void) | undefined;
  online?: boolean | undefined;
}) {
  const t = useTokens();
  return (
    <Sheet open={c !== null} onClose={onClose} label="Chapter actions" testID="chapter-sheet">
      {c ? (
        <View style={{ paddingHorizontal: 20, paddingBottom: 8 }}>
          <View style={{ paddingBottom: 16, paddingTop: 4 }}>
            <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 16, color: t.text }}>
              {s.contentType === 'comic' ? `Issue #${c.number}` : `Chapter ${c.number}`}
            </Text>
            {c.title ? (
              <Text
                numberOfLines={1}
                style={{ fontFamily: fonts.sans.regular, fontSize: 13, color: t.textMuted }}
              >
                {c.title}
              </Text>
            ) : null}
          </View>
          <ActionList
            testID="chapter-action"
            items={[
              { id: 'read', icon: BookOpen, label: 'Read', onPress: () => onRead(c) },
              ...(onMove ? [moveFileItem(online, () => onMove(c))] : []),
            ]}
          />
        </View>
      ) : null}
    </Sheet>
  );
}

/* ---------- More (iOS action sheet / Android drop menu) ---------- */

export function moreGroups({
  device = 'this phone',
  single,
  admin,
  nothing,
  onDownload,
  onSearch,
  onMagnet,
  onOrganize,
  onRefresh,
  onSettings,
  onDelete,
  onReplay,
}: {
  /** "this phone" / "this iPad" / "this tablet" in the download item. */
  device?: string | undefined;
  single: boolean;
  admin: boolean;
  nothing: boolean;
  onDownload: () => void;
  onSearch: () => void;
  onMagnet: () => void;
  onOrganize: () => void;
  onRefresh: () => void;
  onSettings: () => void;
  onDelete: () => void;
  /** Admin: replay the matcher for this series (optional on older callers). */
  onReplay?: (() => void) | undefined;
}): MenuItem[][] {
  const groups: MenuItem[][] = [];
  if (!nothing) {
    groups.push([
      {
        id: 'download',
        icon: Download,
        label: single ? `Download to ${device}` : `Download all to ${device}`,
        onPress: onDownload,
      },
    ]);
  }
  // Searching and grabbing what the search offers is open to members; adding
  // a download manually (any magnet) stays admin-only, like the server.
  const search: MenuItem = {
    id: 'search',
    icon: Search,
    label: 'Search releases',
    onPress: onSearch,
  };
  if (!admin) groups.push([search]);
  if (admin) {
    groups.push([
      search,
      { id: 'magnet', icon: Magnet, label: 'Add a download manually', onPress: onMagnet },
      { id: 'organize', icon: Wand2, label: 'Organize files', onPress: onOrganize },
      ...(onReplay
        ? [{ id: 'replay', icon: History, label: 'Replay matcher', onPress: onReplay }]
        : []),
    ]);
    groups.push([
      { id: 'refresh', icon: RefreshCw, label: 'Refresh metadata', onPress: onRefresh },
      { id: 'settings', icon: Settings2, label: 'Series settings', onPress: onSettings },
    ]);
    groups.push([
      { id: 'delete', icon: Trash2, label: 'Delete series', danger: true, onPress: onDelete },
    ]);
  }
  return groups;
}

export function MoreMenu({
  open,
  onClose,
  title,
  groups,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  groups: MenuItem[][];
}) {
  const android = useKitPlatform() === 'android';
  const insets = useSafeAreaInsets();
  // Every item closes the menu first, then runs. On iOS the next sheet waits
  // for this one to finish sliding away: UIKit can’t present a modal while
  // another is still being dismissed.
  const wrapped = groups.map((g) =>
    g.map((it) => ({
      ...it,
      onPress: () => {
        onClose();
        if (android) it.onPress();
        else setTimeout(it.onPress, MODAL_HANDOFF_MS);
      },
    })),
  );
  if (android) {
    return <DropMenu open={open} onClose={onClose} groups={wrapped} top={insets.top + 56} />;
  }
  return (
    <Sheet open={open} onClose={onClose} label="More actions" testID="more-sheet">
      <SheetHeader title={title} onClose={onClose} />
      <View style={{ paddingHorizontal: 20, paddingBottom: 8, gap: 10 }}>
        {wrapped.map((g, i) => (
          <ActionList key={i} testID="more" items={g} />
        ))}
      </View>
    </Sheet>
  );
}
