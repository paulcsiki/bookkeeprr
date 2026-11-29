import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { ChevronRight, FolderSearch, Search } from 'lucide-react-native';
import {
  Banner,
  Button,
  Card,
  EmptyState,
  Field,
  Lead,
  SwitchRow,
  TextField,
  toast,
} from '@/components/kit';
import { TypePill, TYPE_NAME } from '@/components/kit/TypePill';
import { PANE_GUTTER, usePane } from '@/components/kit/PaneContext';
import { SCREEN_GUTTER, useBottomClearance } from '@/components/kit/Screen';
import { useLayout } from '@/responsive/useLayout';
import { Checkbox } from '@/components/Checkbox';
import { apiErrorMessage } from '@/api/error-message';
import {
  defaultProfileId,
  useImportAdopt,
  useImportScan,
  useLibraryGroups,
  useQualityProfiles,
} from '@/api/hooks';
import type { ImportCandidate, ImportContentType, ImportMatchedItem } from '@/api/schemas';
import { useIsOnline, useOnlineGate } from '@/features/system/online';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { MatchSheet, PickSheet } from './ImportSheets';
import {
  blockedReason,
  buildAdoptRows,
  IMPORT_TYPES,
  importedLine,
  importTypeToApp,
  isImportable,
  itemFacts,
  seedRow,
  skippedLines,
  SOURCE_SHORT,
  type ImportRowState,
} from './model';

/** Content width from which the options and the results sit side by side. */
export const TWO_COLUMN_MIN_WIDTH = 720;

type Pick =
  | { kind: 'target' }
  | { kind: 'row-type' | 'row-quality'; path: string }
  | { kind: 'bulk-monitor' | 'bulk-type' | 'bulk-quality' };

/**
 * The library import flow (web `/library/import`): scan the library folders or
 * any folder, review the per-item matches, then import the checked rows. Admin
 * only (the page frame gates it). On a wide page (a pushed screen on a tablet or an
 * unfolded foldable) the options sit beside the results; in a settings pane or
 * on a phone it is one column.
 */
export function ImportFlow() {
  const t = useTokens();
  const online = useIsOnline();
  const { gate } = useOnlineGate();
  const pane = usePane();
  const { isTablet } = useLayout();
  // Two columns only when the page itself is wide: a settings pane or a phone is one column.
  const [width, setWidth] = useState(0);
  const twoPane = width >= TWO_COLUMN_MIN_WIDTH;
  const scan = useImportScan();
  const adopt = useImportAdopt();
  const groupsQ = useLibraryGroups();
  const profilesQ = useQualityProfiles();

  const [folderInput, setFolderInput] = useState('');
  /** The folder of the last scan (null: the library folders); mirroring starts here. */
  const [scanRoot, setScanRoot] = useState<string | null>(null);
  const [target, setTarget] = useState<number | null>(null);
  const [mirror, setMirror] = useState(false);
  const [pick, setPick] = useState<Pick | null>(null);
  const [matchPath, setMatchPath] = useState<string | null>(null);
  const [rows, setRows] = useState<Record<string, ImportRowState>>({});
  const [checked, setChecked] = useState<Set<string>>(new Set());

  const profiles = profilesQ.data ?? [];
  const profileId = defaultProfileId(profiles) ?? null;
  const items: ImportMatchedItem[] = scan.data?.items ?? [];
  const folderTyped = folderInput.trim();
  const folderOk = folderTyped === '' || folderTyped.startsWith('/');
  const targetGroup = groupsQ.data?.groups.find((g) => g.id === target) ?? null;

  const runScan = useCallback(
    (folder: string | null) => {
      setScanRoot(folder);
      scan.mutate(folder, {
        onSuccess: (r) => {
          setRows({});
          setChecked(new Set(r.items.map((i) => i.path)));
        },
      });
    },
    // `scan.mutate` is stable.
    [],
  );

  // Web scans the library folders as the page opens.
  useEffect(() => {
    if (online) runScan(null);
    // Once, on open.
  }, []);

  const rowOf = (i: ImportMatchedItem): ImportRowState => rows[i.path] ?? seedRow(i, profileId);
  const patchRow = (path: string, patch: Partial<ImportRowState>) => {
    const item = items.find((i) => i.path === path);
    if (!item) return;
    setRows((r) => ({ ...r, [path]: { ...(r[path] ?? seedRow(item, profileId)), ...patch } }));
  };
  const patchChecked = (patch: Partial<ImportRowState>) => {
    setRows((r) => {
      const next = { ...r };
      for (const i of items) {
        if (checked.has(i.path))
          next[i.path] = { ...(r[i.path] ?? seedRow(i, profileId)), ...patch };
      }
      return next;
    });
  };

  const checkedItems = items.filter((i) => checked.has(i.path));
  const importable = checkedItems.filter((i) => isImportable(i, rowOf(i)));
  const allChecked = items.length > 0 && checked.size === items.length;

  const onScan = gate(() => {
    if (!folderOk) return;
    runScan(folderTyped === '' ? null : folderTyped);
  });

  const onImport = gate(async () => {
    // Never guess a profile id: the server would reject every row.
    if (profileId === null) return;
    const body = buildAdoptRows(
      importable.map((item) => ({ item, state: rowOf(item) })),
      { groupId: target, mirror, scanRoot, defaultProfileId: profileId },
    );
    try {
      const r = await adopt.mutateAsync(body);
      toast({ message: importedLine(r.imported, r.seriesIds.length), tone: 'ok' });
      if (r.skipped.length > 0) {
        toast({
          message: `${r.skipped.length} ${r.skipped.length === 1 ? 'item' : 'items'} skipped`,
          sub: skippedLines(r.skipped),
          tone: 'err',
          durationMs: 15_000,
        });
      }
      // Reload so the newly tracked files drop out of the list.
      runScan(scanRoot);
    } catch (e) {
      toast({ message: apiErrorMessage(e, "Couldn't import those items."), tone: 'err' });
    }
  });

  const matchItem = items.find((i) => i.path === matchPath) ?? null;
  const pickRow = pick && 'path' in pick ? items.find((i) => i.path === pick.path) : undefined;
  const pickState = pickRow ? rowOf(pickRow) : undefined;

  const typeOptions = IMPORT_TYPES.map((v) => ({ value: v, label: TYPE_NAME[importTypeToApp(v)] }));
  const qualityOptions = profiles.map((p) => ({ value: p.id, label: p.name }));
  const targetOptions = [
    { value: null as number | null, label: 'Library root' },
    ...(groupsQ.data?.groups ?? []).map((g) => ({ value: g.id as number | null, label: g.path })),
  ];

  const options = (
    <Card title="Scan" testID="import-options">
      <TextField
        testID="import-folder"
        label="Folder"
        mono
        value={folderInput}
        onChangeText={setFolderInput}
        placeholder="/media/comics/backlog"
        autoCapitalize="none"
        autoCorrect={false}
        {...(!folderOk
          ? { error: 'Must be an absolute path.' }
          : { helper: 'Leave empty to scan the library folders.' })}
      />
      <Field
        label="New series go to"
        hint="The library group every series this import creates lands in."
      >
        <Pressable
          testID="import-target"
          accessibilityRole="button"
          accessibilityLabel="New series go to"
          onPress={() => setPick({ kind: 'target' })}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            minHeight: 48,
            paddingHorizontal: 14,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: t.input,
            backgroundColor: t.sunken,
          }}
        >
          <Text
            numberOfLines={1}
            style={{ flex: 1, fontFamily: fonts.sans.regular, fontSize: 15, color: t.text }}
          >
            {targetGroup ? targetGroup.path : 'Library root'}
          </Text>
          <ChevronRight size={16} color={t.textMuted} />
        </Pressable>
      </Field>
      <SwitchRow
        testID="import-mirror"
        label="Mirror folders as groups"
        hint="Subfolders between the scanned folder and each series folder become nested groups. Off puts every new series straight into the group above."
        on={mirror}
        onChange={setMirror}
      />
      <Button
        testID="import-scan"
        label={scan.isPending ? 'Scanning...' : 'Scan'}
        icon={Search}
        size="lg"
        loading={scan.isPending}
        disabled={!folderOk || !online}
        onPress={() => void onScan()}
      />
    </Card>
  );

  const profilesBlocked = !profilesQ.isSuccess || profiles.length === 0;
  const resultsHeader = (
    <View style={{ gap: 12, minWidth: 0 }} testID="import-results">
      {profilesQ.isError || (profilesQ.isSuccess && profiles.length === 0) ? (
        <Banner tone="err" testID="import-profiles-error">
          <Text style={[text.bodySm, { color: t.text }]}>
            {profilesQ.isError
              ? "Quality profiles couldn't be loaded, so nothing can be imported yet."
              : 'There are no quality profiles, so nothing can be imported yet.'}
          </Text>
          <View style={{ marginTop: 8, alignSelf: 'flex-start' }}>
            <Button
              testID="import-profiles-retry"
              variant="secondary"
              size="sm"
              label="Retry"
              onPress={() => void profilesQ.refetch()}
            />
          </View>
        </Banner>
      ) : null}
      {scan.isPending ? (
        <View style={{ alignItems: 'center', gap: 10, padding: 24 }} testID="import-scanning">
          <ActivityIndicator color={t.textMuted} />
          <Text style={[text.bodySm, { color: t.textMuted }]}>
            {scanRoot === null ? 'Scanning library folders...' : `Scanning ${scanRoot}...`}
          </Text>
        </View>
      ) : scan.isError ? (
        <Banner tone="err" testID="import-error">
          {apiErrorMessage(scan.error, "Couldn't scan. Check the folder and try again.")}
        </Banner>
      ) : scan.data !== undefined && items.length === 0 ? (
        <EmptyState
          variant="muted"
          icon={FolderSearch}
          title="Nothing to import"
          body={
            scanRoot === null
              ? 'No untracked files were found in the library folders.'
              : `No untracked files were found in ${scanRoot}.`
          }
          testID="import-empty"
        />
      ) : items.length > 0 ? (
        <>
          <View
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}
            testID="import-toolbar"
          >
            <Checkbox
              testID="import-select-all"
              checked={allChecked}
              onChange={(on) => setChecked(on ? new Set(items.map((i) => i.path)) : new Set())}
            />
            <Text style={[text.bodySm, { color: t.textMuted, flex: 1 }]}>
              <Text style={{ fontFamily: fonts.mono.regular, color: t.text }}>{checked.size}</Text>
              {` of ${items.length} selected`}
            </Text>
          </View>
          {checked.size > 0 ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} testID="import-bulk">
              <Chip
                testID="import-bulk-monitor"
                label="Monitor"
                onPress={() => setPick({ kind: 'bulk-monitor' })}
              />
              <Chip
                testID="import-bulk-type"
                label="Content type"
                onPress={() => setPick({ kind: 'bulk-type' })}
              />
              <Chip
                testID="import-bulk-quality"
                label="Quality profile"
                onPress={() => setPick({ kind: 'bulk-quality' })}
              />
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );

  const rowsExtra = useMemo(() => ({ rows, checked, profiles }), [rows, checked, profiles]);
  const renderItem = ({ item }: { item: ImportMatchedItem }) => (
    <View style={{ marginBottom: 12 }}>
      <ImportRow
        item={item}
        state={rowOf(item)}
        checked={checked.has(item.path)}
        profileName={profiles.find((p) => p.id === rowOf(item).qualityProfileId)?.name ?? null}
        onCheck={(on) =>
          setChecked((s) => {
            const n = new Set(s);
            if (on) n.add(item.path);
            else n.delete(item.path);
            return n;
          })
        }
        onMatch={() => setMatchPath(item.path)}
        onMonitor={(v) => patchRow(item.path, { monitor: v })}
        onType={() => setPick({ kind: 'row-type', path: item.path })}
        onQuality={() => setPick({ kind: 'row-quality', path: item.path })}
      />
    </View>
  );

  const bottom = useBottomClearance(32);
  const barBottom = useBottomClearance(12);
  const gutter = pane ? PANE_GUTTER : isTablet ? 28 : SCREEN_GUTTER;
  const importBar =
    importable.length > 0 || checked.size > 0 ? (
      <View style={{ paddingHorizontal: gutter, paddingTop: 8, paddingBottom: barBottom }}>
        <Button
          testID="import-run"
          label={
            adopt.isPending
              ? 'Importing...'
              : `Import ${importable.length} ${importable.length === 1 ? 'item' : 'items'}`
          }
          size="lg"
          loading={adopt.isPending}
          disabled={importable.length === 0 || !online || profilesBlocked}
          onPress={() => void onImport()}
        />
      </View>
    ) : null;

  const lead = (
    <Lead>
      Review untracked files found on disk. Confirm the match, content type and quality profile for
      each item, then import them into your library. Files stay where they are.
    </Lead>
  );
  const list = (header: ReactElement) => (
    <View style={{ flex: 1 }}>
      <FlashList
        testID="import-list"
        data={items}
        extraData={rowsExtra}
        keyExtractor={(i: ImportMatchedItem) => i.path}
        renderItem={renderItem}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={header}
        contentContainerStyle={{
          paddingHorizontal: gutter,
          paddingBottom: importBar ? 16 : bottom,
        }}
      />
    </View>
  );

  return (
    <View
      testID="import-flow"
      style={{ flex: 1 }}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
    >
      {twoPane ? (
        <View style={{ flex: 1, flexDirection: 'row', gap: 20 }} testID="import-two-pane">
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ gap: 16, paddingLeft: gutter, paddingBottom: bottom }}
            keyboardShouldPersistTaps="handled"
          >
            {lead}
            {options}
          </ScrollView>
          <View style={{ flex: 1 }}>{list(resultsHeader)}</View>
        </View>
      ) : (
        list(
          <View style={{ gap: 16, marginBottom: 12 }}>
            {lead}
            {options}
            {resultsHeader}
          </View>,
        )
      )}
      {importBar}

      <PickSheet<number | null>
        testID="import-target-sheet"
        open={pick?.kind === 'target'}
        onClose={() => setPick(null)}
        title="New series go to"
        options={targetOptions}
        value={target}
        onPick={setTarget}
      />
      <PickSheet<ImportContentType>
        testID="import-type-sheet"
        open={pick?.kind === 'row-type' || pick?.kind === 'bulk-type'}
        onClose={() => setPick(null)}
        title="Content type"
        sub={pick?.kind === 'bulk-type' ? `${checked.size} selected` : pickRow?.detectedTitle}
        options={typeOptions}
        value={pick?.kind === 'row-type' ? pickState?.contentType : undefined}
        onPick={(v) =>
          pick?.kind === 'row-type'
            ? patchRow(pick.path, { contentType: v })
            : patchChecked({ contentType: v })
        }
      />
      <PickSheet<number>
        testID="import-quality-sheet"
        open={pick?.kind === 'row-quality' || pick?.kind === 'bulk-quality'}
        onClose={() => setPick(null)}
        title="Quality profile"
        sub={pick?.kind === 'bulk-quality' ? `${checked.size} selected` : pickRow?.detectedTitle}
        options={qualityOptions}
        value={
          pick?.kind === 'row-quality' ? (pickState?.qualityProfileId ?? undefined) : undefined
        }
        onPick={(v) =>
          pick?.kind === 'row-quality'
            ? patchRow(pick.path, { qualityProfileId: v })
            : patchChecked({ qualityProfileId: v })
        }
      />
      <PickSheet<string>
        testID="import-monitor-sheet"
        open={pick?.kind === 'bulk-monitor'}
        onClose={() => setPick(null)}
        title="Monitor"
        sub={`${checked.size} selected`}
        options={[
          { value: 'true', label: 'Monitor all volumes' },
          { value: 'false', label: "Don't monitor" },
        ]}
        value={undefined}
        onPick={(v) => patchChecked({ monitor: v === 'true' })}
      />
      <MatchSheet
        item={matchItem && !matchItem.existingSeries ? matchItem : null}
        contentType={matchItem ? rowOf(matchItem).contentType : 'ebook'}
        value={matchItem ? rowOf(matchItem).chosenMatch : null}
        onClose={() => setMatchPath(null)}
        onPick={(c: ImportCandidate) =>
          matchPath !== null && patchRow(matchPath, { chosenMatch: c })
        }
      />
    </View>
  );
}

function Chip({ label, onPress, testID }: { label: string; onPress: () => void; testID: string }) {
  const t = useTokens();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      style={{
        minHeight: 36,
        paddingHorizontal: 14,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.elevated,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
      }}
    >
      <Text style={{ fontFamily: fonts.sans.medium, fontSize: 13.5, color: t.text }}>{label}</Text>
      <ChevronRight size={14} color={t.textMuted} />
    </Pressable>
  );
}

function ImportRow({
  item,
  state,
  checked,
  profileName,
  onCheck,
  onMatch,
  onMonitor,
  onType,
  onQuality,
}: {
  item: ImportMatchedItem;
  state: ImportRowState;
  checked: boolean;
  profileName: string | null;
  onCheck: (on: boolean) => void;
  onMatch: () => void;
  onMonitor: (v: boolean) => void;
  onType: () => void;
  onQuality: () => void;
}) {
  const t = useTokens();
  const existing = item.existingSeries ?? null;
  const m = state.chosenMatch;
  const blocked = checked ? blockedReason(item, state) : null;
  return (
    <View
      testID={`import-row-${item.detectedTitle}`}
      style={{
        gap: 10,
        padding: 14,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.surface,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
        <Checkbox
          testID={`import-check-${item.detectedTitle}`}
          checked={checked}
          onChange={onCheck}
        />
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text
            numberOfLines={2}
            style={{ fontFamily: fonts.sans.semibold, fontSize: 15.5, color: t.text }}
          >
            {item.detectedTitle}
          </Text>
          <Text
            numberOfLines={1}
            ellipsizeMode="head"
            style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted }}
          >
            {item.path}
          </Text>
          <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted }}>
            {itemFacts(item)}
          </Text>
        </View>
        <TypePill type={importTypeToApp(state.contentType)} size="xs" />
      </View>

      {existing ? (
        <View testID={`import-existing-${item.detectedTitle}`} style={{ paddingLeft: 34 }}>
          <Text style={[text.bodySm, { color: t.text }]} numberOfLines={2}>
            {`Add to ${existing.title}`}
            <Text style={{ fontFamily: fonts.mono.regular, color: t.textMuted }}>
              {`  vol ${existing.volume}`}
            </Text>
          </Text>
        </View>
      ) : (
        <Pressable
          testID={`import-match-btn-${item.detectedTitle}`}
          accessibilityRole="button"
          accessibilityLabel={`Match for ${item.detectedTitle}`}
          onPress={onMatch}
          style={{
            marginLeft: 34,
            minHeight: 44,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            paddingHorizontal: 12,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: blocked ? t.err : t.input,
            backgroundColor: t.sunken,
          }}
        >
          <Text
            numberOfLines={1}
            style={{
              flex: 1,
              fontFamily: fonts.sans.regular,
              fontSize: 14.5,
              color: m ? t.text : t.textMuted,
            }}
          >
            {m ? m.title : 'No match - tap to search'}
          </Text>
          {m ? (
            <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11, color: t.textMuted }}>
              {[m.year, SOURCE_SHORT[m.source] ?? m.source].filter((x) => x != null).join(' · ')}
            </Text>
          ) : null}
          <ChevronRight size={16} color={t.textMuted} />
        </Pressable>
      )}
      {blocked ? (
        <Text
          testID={`import-blocked-${item.detectedTitle}`}
          style={[text.rowSub, { color: t.err, paddingLeft: 34 }]}
        >
          {blocked}
        </Text>
      ) : null}

      <View style={{ paddingLeft: 34, gap: 8 }}>
        <SwitchRow
          testID={`import-monitor-${item.detectedTitle}`}
          label="Monitor"
          on={state.monitor}
          onChange={onMonitor}
        />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Chip
            testID={`import-type-${item.detectedTitle}`}
            label={TYPE_NAME[importTypeToApp(state.contentType)]}
            onPress={onType}
          />
          <Chip
            testID={`import-quality-${item.detectedTitle}`}
            label={profileName ?? 'Quality profile'}
            onPress={onQuality}
          />
        </View>
      </View>
    </View>
  );
}
