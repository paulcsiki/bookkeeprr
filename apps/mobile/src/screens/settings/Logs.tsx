import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Check, ChevronDown, RefreshCw, ScrollText, Share2 } from 'lucide-react-native';
import {
  BarIconButton,
  Banner,
  Lead,
  AdaptiveSheet,
  OfflineBanner,
  PANE_GUTTER,
  SCREEN_GUTTER,
  Screen,
  useBottomClearance,
  usePane,
} from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { useLayout } from '@/responsive/useLayout';
import { SplitView } from '@/responsive/SplitView';
import { useMe, useLogFiles } from '@/api/hooks';
import type { LogFileInfo } from '@/api/schemas';
import { LogTailViewer } from '@/features/settings/logs/LogTailViewer';
import { dayLabel, sizeLabel } from '@/features/settings/server/format';
import { SettingsOfflineState } from '@/features/settings/SettingsOfflineState';
import { useIsOnline } from '@/features/system/online';

function FileRow({
  file,
  active,
  last,
  onPress,
}: {
  file: LogFileInfo;
  active: boolean;
  last?: boolean;
  onPress: () => void;
}) {
  const t = useTokens();
  return (
    <Pressable
      testID={`log-file-${file.name}`}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        minHeight: 56,
        paddingHorizontal: 16,
        borderBottomWidth: last ? 0 : 1,
        borderBottomColor: t.border,
        backgroundColor: pressed ? t.hover : 'transparent',
      })}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          numberOfLines={1}
          style={{ fontFamily: fonts.mono.regular, fontSize: 13, color: t.text }}
        >
          {file.name}
        </Text>
        <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11, color: t.textMuted }}>
          {`${sizeLabel(file.sizeBytes)} · ${dayLabel(file.mtime)}`}
        </Text>
      </View>
      {active ? <Check size={16} color={t.primary} /> : null}
    </Pressable>
  );
}

/** The files list as a grouped card (sheet and tablet rail). */
function FileList({
  files,
  selected,
  onPick,
}: {
  files: LogFileInfo[];
  selected: string | null;
  onPick: (name: string) => void;
}) {
  const t = useTokens();
  return (
    <View
      style={{
        borderRadius: 16,
        backgroundColor: t.elevated,
        overflow: 'hidden',
      }}
    >
      {files.map((f, i) => (
        <FileRow
          key={f.name}
          file={f}
          active={selected === f.name}
          last={i === files.length - 1}
          onPress={() => onPick(f.name)}
        />
      ))}
    </View>
  );
}

export default function Logs() {
  const listBottom = useBottomClearance(24);
  const t = useTokens();
  const navigation = useNavigation();
  const layout = useLayout();
  // A page in the tablet Settings pane is one full-height panel (file picker
  // sheet + viewer); the file list beside the viewer is for a full-screen page.
  const pane = usePane();
  const me = useMe();
  const isAdmin = me.data?.role === 'admin';
  const online = useIsOnline();

  const files = useLogFiles();
  const list = files.data?.files ?? [];

  const [selected, setSelected] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const shareRef = useRef<(() => void) | null>(null);
  const setShare = useCallback((fn: () => void) => {
    shareRef.current = fn;
  }, []);

  // Auto-select the newest file (highest mtime) once the list loads.
  useEffect(() => {
    if (selected != null || list.length === 0) return;
    const newest = [...list].sort((a, b) => b.mtime - a.mtime)[0];
    if (newest) setSelected(newest.name);
  }, [list, selected]);

  const gutter = pane?.kind === 'pane' ? PANE_GUTTER : layout.isTablet ? 28 : SCREEN_GUTTER;
  const common = {
    testID: 'screen-logs',
    title: 'Logs',
    back: { label: 'Settings', onPress: () => navigation.goBack() },
  } as const;

  if (me.data !== undefined && !isAdmin) {
    return (
      <Screen {...common}>
        <Banner tone="info" testID="logs-readonly-note">
          Logs require an administrator account.
        </Banner>
      </Screen>
    );
  }

  if (!online && files.data === undefined) {
    return (
      <Screen {...common} banner={<OfflineBanner message="Logs open again when you reconnect." />}>
        <SettingsOfflineState />
      </Screen>
    );
  }

  const selectedFile = list.find((f) => f.name === selected) ?? null;
  const viewer = selected ? (
    <LogTailViewer name={selected} onShareRef={setShare} />
  ) : (
    <View style={{ flex: 1, justifyContent: 'center' }}>
      <Text style={[text.bodySm, { color: t.textMuted, textAlign: 'center' }]}>
        {files.isLoading
          ? 'Loading…'
          : files.isError
            ? "Couldn't load the log files."
            : 'No log files.'}
      </Text>
    </View>
  );

  const share = selected ? (
    <BarIconButton
      testID="log-share"
      icon={Share2}
      label="Share log"
      onPress={() => shareRef.current?.()}
    />
  ) : undefined;

  const lead = (
    <Lead>
      What the server is doing. A new file starts each day; old ones are removed after 7 days.
    </Lead>
  );

  if (layout.twoPane && pane?.kind !== 'pane') {
    return (
      <Screen {...common} scroll={false} header={lead} actions={share}>
        <SplitView
          testID="logs-split"
          left={
            <ScrollView
              testID="logs-list-scroll"
              contentContainerStyle={{ paddingHorizontal: gutter, paddingBottom: listBottom }}
            >
              {list.length === 0 ? (
                <Text
                  style={[text.bodySm, { color: t.textMuted, padding: 24, textAlign: 'center' }]}
                >
                  {files.isLoading ? 'Loading…' : 'No log files.'}
                </Text>
              ) : (
                <FileList files={list} selected={selected} onPick={setSelected} />
              )}
            </ScrollView>
          }
          right={<View style={{ flex: 1, paddingHorizontal: gutter }}>{viewer}</View>}
        />
      </Screen>
    );
  }

  const refresh = (
    <Pressable
      testID="log-files-refresh"
      accessibilityRole="button"
      accessibilityLabel="Refresh"
      onPress={() => void files.refetch()}
      style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center' }}
    >
      <RefreshCw size={16} color={t.textMuted} />
    </Pressable>
  );

  // Portrait: a picker (trigger + sheet) replaces the inline file list so the
  // log panel gets the full remaining height.
  return (
    <>
      <Screen {...common} scroll={false} header={lead} actions={share}>
        <View style={{ flex: 1, paddingHorizontal: gutter }}>
          <Pressable
            testID="log-file-picker"
            accessibilityRole="button"
            accessibilityLabel="Log file"
            onPress={() => setPickerOpen(true)}
            disabled={list.length === 0}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              height: 48,
              paddingHorizontal: 14,
              marginBottom: 10,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: t.border,
              backgroundColor: t.surface,
            }}
          >
            <ScrollText size={16} color={t.textMuted} />
            <Text
              numberOfLines={1}
              style={{ flex: 1, fontFamily: fonts.mono.regular, fontSize: 13.5, color: t.text }}
            >
              {files.isLoading
                ? 'Loading…'
                : (selectedFile?.name ??
                  (list.length === 0 ? 'No log files' : 'Select a log file'))}
            </Text>
            <ChevronDown size={16} color={t.textMuted} />
          </Pressable>
          <View style={{ flex: 1 }}>{viewer}</View>
        </View>
      </Screen>
      <AdaptiveSheet
        testID="log-file-sheet"
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        label="Log files"
        title="Log files"
        extra={refresh}
      >
        <View style={{ paddingHorizontal: 20, paddingBottom: 20 }}>
          {layout.isTablet ? <View style={{ alignItems: 'flex-end' }}>{refresh}</View> : null}
          <FileList
            files={list}
            selected={selected}
            onPick={(name) => {
              setSelected(name);
              setPickerOpen(false);
            }}
          />
        </View>
      </AdaptiveSheet>
    </>
  );
}
