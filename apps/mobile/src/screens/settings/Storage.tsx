import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import {
  AdaptiveSheet,
  Card,
  Field,
  Lead,
  NumberStepper,
  SaveBar,
  Segmented,
  SwitchRow,
  TextField,
  toast,
  TYPE_PLURAL,
  typeColor,
  useDirty,
} from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { apiErrorMessage } from '@/api/error-message';
import { useStorage, useSaveStorage } from '@/api/hooks';
import type { StorageSettings, TorrentCleanup } from '@/api/schemas/library';
import { LibraryPage } from '@/features/settings/library/LibraryPage';
import {
  DEFAULT_CATEGORY,
  DEFAULT_ROOT,
  SERVER_TYPES,
  toKitType,
  type ServerType,
} from '@/features/settings/library/typeMap';
import { SettingsQueryState } from '@/features/settings/SettingsQueryState';
import { useIsOnline, useOnlineGate } from '@/features/system/online';

type Mode = TorrentCleanup['mode'];

const MODES: { value: Mode; label: string }[] = [
  { value: 'never', label: 'Never' },
  { value: 'after_import', label: 'On import' },
  { value: 'after_ratio', label: 'Ratio' },
  { value: 'after_seed_time', label: 'Seed time' },
];

interface Draft {
  roots: Record<ServerType, string>;
  cats: Record<ServerType, string>;
  mode: Mode;
  ratio: number;
  minutes: number;
  deleteFiles: boolean;
  cache: boolean;
  cacheDir: string;
}

function seedDraft(data: StorageSettings): Draft {
  const roots = {} as Record<ServerType, string>;
  const cats = {} as Record<ServerType, string>;
  for (const ct of SERVER_TYPES) {
    roots[ct] = data.contentTypePaths[ct]?.libraryRoot ?? '';
    cats[ct] = data.contentTypePaths[ct]?.qbtCategory ?? '';
  }
  return {
    roots,
    cats,
    mode: data.torrentCleanup.mode,
    ratio: data.torrentCleanup.ratio ?? 2,
    minutes: data.torrentCleanup.seedMinutes ?? 1440,
    deleteFiles: data.torrentCleanup.deleteFiles,
    cache: data.imageCache.enabled,
    cacheDir: data.imageCache.dir,
  };
}

// The exact PUT body the server expects: all five types with both keys,
// `ratio` only for the ratio mode and `seedMinutes` only for the seed-time mode.
function buildBody(d: Draft): StorageSettings {
  const contentTypePaths: StorageSettings['contentTypePaths'] = {};
  for (const ct of SERVER_TYPES) {
    contentTypePaths[ct] = { libraryRoot: d.roots[ct].trim(), qbtCategory: d.cats[ct].trim() };
  }
  const torrentCleanup: TorrentCleanup = {
    mode: d.mode,
    deleteFiles: d.deleteFiles,
    ...(d.mode === 'after_ratio' && d.ratio > 0 ? { ratio: d.ratio } : {}),
    ...(d.mode === 'after_seed_time' && d.minutes >= 1
      ? { seedMinutes: Math.round(d.minutes) }
      : {}),
  };
  return { contentTypePaths, torrentCleanup, imageCache: { enabled: d.cache, dir: d.cacheDir } };
}

const EMPTY: StorageSettings = {
  contentTypePaths: {},
  torrentCleanup: { mode: 'never', deleteFiles: false },
  imageCache: { enabled: false, dir: '' },
};

const badPath = (v: string) => v.trim() !== '' && !v.trim().startsWith('/');

export default function Storage() {
  const q = useStorage();
  const save = useSaveStorage();
  const online = useIsOnline();
  const { gate } = useOnlineGate();
  const form = useDirty<Draft>(q.data ? seedDraft(q.data) : seedDraft(EMPTY));
  const { dirty, rebase } = form;
  const [edit, setEdit] = useState<ServerType | null>(null);

  const seedKey = q.data ? JSON.stringify(seedDraft(q.data)) : '';
  useEffect(() => {
    if (q.data && !dirty) rebase(seedDraft(q.data));
    // Re-seed from the server only while the form is clean.
  }, [seedKey]);

  const d = form.v;
  const badType = SERVER_TYPES.find((ct) => badPath(d.roots[ct]));
  const ratioBad = d.mode === 'after_ratio' && !(d.ratio > 0);
  const error = !online
    ? 'Reconnect to save'
    : badType
      ? 'Fix the folder paths before saving'
      : ratioBad
        ? 'Enter a seed ratio greater than 0'
        : null;

  const onSave = gate(async () => {
    try {
      await save.mutateAsync(buildBody(d));
      form.commit();
      toast({ message: 'Storage saved', tone: 'ok' });
    } catch (e) {
      toast({ message: apiErrorMessage(e, "Couldn't save storage settings."), tone: 'err' });
    }
  });

  return (
    <LibraryPage
      title="Storage"
      testID="screen-storage"
      readonlyTestID="storage-readonly-note"
      offlineMessage="Storage settings load again when you reconnect."
      floating={
        dirty ? (
          <SaveBar
            dirty
            error={error}
            saving={save.isPending}
            onDiscard={form.discard}
            onSave={() => void onSave()}
          />
        ) : undefined
      }
    >
      <Lead>
        Where each content type lives on disk, which category or label it downloads into, and what
        happens to torrents after import.
      </Lead>
      <SettingsQueryState
        testID="storage"
        online={online}
        isLoading={q.isLoading}
        isError={q.isError}
        hasData={q.data !== undefined}
        onRetry={() => void q.refetch()}
        errorTitle="Couldn't load storage settings"
        skeletonHeight={300}
      >
        <View style={{ gap: 20, marginTop: 20 }}>
          <Card
            title="Library folders"
            desc="Each type can have its own folder and category. Leave one blank to use the default."
            gap={0}
            testID="storage-folders"
          >
            <View style={{ marginHorizontal: -16, marginBottom: -16 }}>
              {SERVER_TYPES.map((ct) => (
                <FolderRow
                  key={ct}
                  ct={ct}
                  root={d.roots[ct].trim() || DEFAULT_ROOT[ct]}
                  category={d.cats[ct].trim() || DEFAULT_CATEGORY[ct]}
                  onPress={() => setEdit(ct)}
                />
              ))}
            </View>
          </Card>

          <Card
            title="After import"
            desc="Imports are hardlinks or copies, so removing the torrent never touches your library."
            testID="storage-cleanup"
          >
            <Field
              label="Remove torrents from the torrent client"
              hint="Off by default, so torrents keep seeding."
            >
              <Segmented
                size="sm"
                dense
                label="Remove torrents"
                testID="storage-cleanup-mode"
                value={d.mode}
                onChange={(mode) => form.set({ mode })}
                options={MODES.map((m) => ({
                  value: m.value,
                  label: m.label,
                  testID: `storage-cleanup-${m.value}`,
                }))}
              />
            </Field>
            {d.mode === 'after_ratio' ? (
              <NumberStepper
                testID="storage-ratio"
                label="Seed until ratio"
                value={d.ratio}
                onChange={(ratio) => form.set({ ratio })}
                min={0}
                max={50}
                step={0.1}
                error={ratioBad ? 'Enter a ratio greater than 0.' : null}
              />
            ) : null}
            {d.mode === 'after_seed_time' ? (
              <NumberStepper
                testID="storage-seed-minutes"
                label="Seed time"
                unit="min"
                value={d.minutes}
                onChange={(minutes) => form.set({ minutes: Math.round(minutes) })}
                min={1}
                max={100000}
                step={60}
              />
            ) : null}
            {d.mode !== 'never' ? (
              <SwitchRow
                testID="storage-delete-files"
                label="Also delete the downloaded files"
                hint="Frees the space the download used. If the library is on another drive, this removes the original the import copied from."
                on={d.deleteFiles}
                onChange={(deleteFiles) => form.set({ deleteFiles })}
              />
            ) : null}
          </Card>

          <Card
            title="Cover cache"
            desc="Saves library covers on the server so they load fast and survive source outages."
            testID="storage-cache"
          >
            <SwitchRow
              testID="storage-cache-enabled"
              label="Cache library covers"
              hint="Discover and search covers always load directly."
              on={d.cache}
              onChange={(cache) => form.set({ cache })}
            />
            {d.cache ? (
              <TextField
                testID="storage-cache-dir"
                label="Cache folder"
                mono
                value={d.cacheDir}
                onChangeText={(cacheDir) => form.set({ cacheDir })}
                placeholder="/config/cache/images"
                helper="Leave blank to use the default."
              />
            ) : null}
          </Card>
        </View>
      </SettingsQueryState>

      <AdaptiveSheet
        testID="storage-folder-sheet"
        open={edit !== null}
        onClose={() => setEdit(null)}
        label="Edit folder"
        title={edit ? TYPE_PLURAL[toKitType(edit)] : ''}
        onDone={() => setEdit(null)}
        avoidKeyboard
      >
        {edit ? (
          <>
            <View style={{ paddingHorizontal: 20, paddingBottom: 20, gap: 16 }}>
              <TextField
                testID={`storage-${edit}-root`}
                label="Library folder"
                mono
                value={d.roots[edit]}
                onChangeText={(v) => form.set({ roots: { ...d.roots, [edit]: v } })}
                placeholder={DEFAULT_ROOT[edit]}
                {...(badPath(d.roots[edit])
                  ? { error: 'Must be an absolute path.' }
                  : { helper: 'Folders inside follow your Naming templates.' })}
              />
              <TextField
                testID={`storage-${edit}-category`}
                label="Category"
                mono
                value={d.cats[edit]}
                onChangeText={(v) => form.set({ cats: { ...d.cats, [edit]: v } })}
                placeholder={DEFAULT_CATEGORY[edit]}
                helper="A qBittorrent category or an rTorrent label."
              />
            </View>
          </>
        ) : null}
      </AdaptiveSheet>
    </LibraryPage>
  );
}

function FolderRow({
  ct,
  root,
  category,
  onPress,
}: {
  ct: ServerType;
  root: string;
  category: string;
  onPress: () => void;
}) {
  const t = useTokens();
  const kit = toKitType(ct);
  return (
    <Pressable
      testID={`storage-folder-${ct}`}
      accessibilityRole="button"
      accessibilityLabel={`${TYPE_PLURAL[kit]} folder`}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        minHeight: 64,
        paddingHorizontal: 16,
        paddingVertical: 8,
        borderTopWidth: 1,
        borderTopColor: t.border,
        backgroundColor: pressed ? t.hover : 'transparent',
      })}
    >
      <View
        style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: typeColor(t, kit) }}
      />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[text.body, { fontSize: 15, color: t.text }]}>{TYPE_PLURAL[kit]}</Text>
        <Text
          numberOfLines={1}
          style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: t.textMuted }}
        >
          {root} · {category}
        </Text>
      </View>
      <ChevronRight size={16} color={t.textMuted} />
    </Pressable>
  );
}
