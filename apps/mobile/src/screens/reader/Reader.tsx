import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RouteProp } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react-native';
import { useReaderManifest, type ReaderManifestParams } from '@/api/hooks/useReaderManifest';
import { useSeries } from '@/api/hooks/useSeries';
import { usePeers } from '@/api/hooks/usePeers';
import { usePace } from '@/api/hooks/usePace';
import {
  useOfflineSource,
  downloadReadable,
  loadOfflineManifest,
} from '@/state/readerDownloadsStore';
import { writeStoredReaderManifest } from '@/features/reader/lib/offline-download';
import { removeFinishedDownload } from '@/features/downloads/autoRemove';
import { loadOfflineSettings } from '@/features/reader/lib/offline-settings';
import { manifestAtPosition } from '@/features/reader/lib/loc';
import {
  buildReadableKey,
  type ReaderContentType,
  type ReaderManifest,
  type ReaderProgress,
} from '@/api/schemas';
import { useIsOnline } from '@/features/system/online';
import { useAuth } from '@/auth/AuthContext';
import { Cover, useDeviceNoun, useKitPlatform } from '@/components/kit';
import { useLayout } from '@/responsive/useLayout';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { withAlpha } from '@/theme/color';
import type { ReaderThemeKey } from '@/theme/reader-themes';
import type { LibraryStackParamList, ReaderParams } from '@/navigation/types';
import { ReaderThemeProvider, useReaderTheme } from '@/features/reader/ReaderThemeContext';
import { OwnWindowInsets, useNativeModalSidePadding } from '@/components/SideInsets';
import { ComicsReader } from '@/features/reader/ComicsReader';
import { TextReader } from '@/features/reader/TextReader';
import { AudioReader } from '@/features/reader/AudioReader';
import { FinishedView, finishedStats } from '@/features/reader/FinishedView';
import { HandoffCard } from '@/features/reader/HandoffCard';
import { RestartToast } from '@/features/reader/RestartToast';
import { BlurredCover, mobileTypeOf, useCoverSource } from '@/features/reader/BlurredCover';
import type { ContentType } from '@/api/schemas';
import { errorStatus, readerErrorCopy } from './readerErrorCopy';
import { ReaderStatusBar } from '@/features/reader/ReaderStatusBar';
import { getDeviceId } from '@/lib/device-id';

/**
 * The page theme each content type seeds with when Match system is off and
 * nothing was picked: comics on OLED, prose on Paper, audio on Dark.
 */
function seedTheme(contentType: ReaderContentType): ReaderThemeKey {
  switch (contentType) {
    case 'manga':
    case 'comic':
      return 'oled';
    case 'audiobook':
      return 'dark';
    default:
      return 'paper';
  }
}

/** How long to wait for the server's manifest before opening a downloaded copy. */
const MANIFEST_FALLBACK_MS = 8_000;

/** How long the "finished last time" toast stays up. */
const RESTART_TOAST_MS = 2600;

/** A peer more than this far ahead offers the handoff card. */
const HANDOFF_THRESHOLD = 0.05;

function syncedAgo(updatedAt: string): string {
  const diffMin = Math.floor((Date.now() - new Date(updatedAt).getTime()) / 60_000);
  if (diffMin < 1) return 'just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `${diffH}h ago`;
  return `${Math.floor(diffH / 24)}d ago`;
}

/** Route params for a volume: paged files by file id, audio by volume id. */
function paramsFor(next: {
  volumeId: number;
  fileId: number | null;
  reader: string;
}): ReaderParams {
  return next.reader === 'audio' || next.fileId === null
    ? { volumeId: String(next.volumeId) }
    : { fileId: String(next.fileId) };
}

type UpNext = { title: string; coverUrl: string | null; params: ReaderParams; key: string | null };

/**
 * The player for a loaded manifest, plus the Finished screen and the handoff
 * card. Players report `onFinished` when the reader moves past the end (they
 * commit position 1 first); the shell then removes the offline copy, prefetches
 * the next volume when "auto-download next" is on, and shows Finished.
 */
function ReaderSurface({
  manifest: base,
  onBack,
}: {
  manifest: ReaderManifest;
  onBack: () => void;
}) {
  const navigation = useNavigation<NativeStackNavigationProp<LibraryStackParamList>>();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const { isTablet } = useLayout();
  // A handoff jump or Start over reopens the player at a position. Only the
  // progress is overridden, merged over the live manifest, so later refetches
  // (the periodic resource-token refresh) still reach the reader.
  const [overrideProgress, setOverrideProgress] = useState<ReaderProgress | null>(null);
  const [epoch, setEpoch] = useState(0);
  const [finished, setFinished] = useState(false);
  const [handoffDismissed, setHandoffDismissed] = useState(false);
  const openedAt = useRef(Date.now());
  const manifest = useMemo(
    () => (overrideProgress ? { ...base, progress: overrideProgress } : base),
    [base, overrideProgress],
  );
  // A finished readable reopens at the start (server rule): say so for a beat.
  const [restartToast, setRestartToast] = useState(base.progress.restartedFromFinish);
  useEffect(() => {
    if (!restartToast) return;
    const t = setTimeout(() => setRestartToast(false), RESTART_TOAST_MS);
    return () => clearTimeout(t);
  }, [restartToast]);

  const [deviceId, setDeviceId] = useState('');
  useEffect(() => {
    void getDeviceId().then(setDeviceId);
  }, []);
  const { peers } = usePeers(manifest.readableKey, deviceId);
  const { paceLabel } = usePace();
  const seriesQ = useSeries(manifest.seriesId);
  const offlinePaths = useOfflineSource(manifest.readableKey);
  const online = useIsOnline();
  const { state: authState } = useAuth();

  // Up next: the server's `upNext`, else the next volume in the series list.
  const upNext: UpNext | null = (() => {
    if (manifest.upNext) {
      const n = manifest.upNext;
      const key =
        n.reader === 'audio'
          ? buildReadableKey({ kind: 'audio', volumeId: n.volumeId })
          : n.fileId !== null
            ? buildReadableKey({ kind: 'page', fileId: n.fileId })
            : null;
      return {
        title: `${manifest.title}, ${n.title}`,
        coverUrl: n.coverUrl ?? manifest.coverUrl ?? null,
        params: paramsFor(n),
        key,
      };
    }
    const vols = seriesQ.data?.volumesList ?? [];
    const i = vols.findIndex((v) => v.id === manifest.volumeId);
    const v = i >= 0 ? vols[i + 1] : undefined;
    if (!v) return null;
    const audio = manifest.reader === 'audio';
    const fileId = v.libraryFileId ?? null;
    return {
      title: `${manifest.title}, ${v.title ?? `Vol. ${v.number}`}`,
      coverUrl: manifest.coverUrl ?? null,
      params: paramsFor({ volumeId: v.id, fileId, reader: manifest.reader }),
      key: audio
        ? buildReadableKey({ kind: 'audio', volumeId: v.id })
        : fileId !== null
          ? buildReadableKey({ kind: 'page', fileId })
          : null,
    };
  })();

  const onFinished = useCallback(() => {
    // "Remove when finished" (Downloads setting, off by default): free the
    // space once the offline copy has been read.
    if (offlinePaths !== null) {
      void removeFinishedDownload(manifest.readableKey, queryClient);
    }
    // "Auto-download next in series": prefetch the next volume in the
    // background (best-effort; the store's disk-space guard still applies).
    if (upNext?.key && authState.status === 'authenticated' && online) {
      const creds = authState.creds;
      const nextKey = upNext.key;
      void loadOfflineSettings().then((s) => {
        if (!s.autoDownloadNext) return;
        void downloadReadable(nextKey, {
          serverUrl: creds.serverUrl,
          token: creds.token,
          contentType: mobileTypeOf(manifest.contentType),
          title: upNext.title,
          ...(manifest.seriesId != null ? { seriesId: manifest.seriesId } : {}),
        });
      });
    }
    void queryClient.invalidateQueries({ queryKey: ['continue-reading'] });
    setFinished(true);
  }, [offlinePaths, manifest, upNext, authState, online, queryClient]);

  /** Reopen the current player at `position` (remounts it). */
  const reopenAt = (position: number) => {
    setOverrideProgress(manifestAtPosition(manifest, position).progress);
    setEpoch((e) => e + 1);
  };

  if (finished) {
    return (
      <FinishedView
        manifest={manifest}
        stats={finishedStats(manifest, (Date.now() - openedAt.current) / 60_000, paceLabel)}
        upNext={upNext ?? undefined}
        // `replace`, not `push`: swap the finished reader for the next one so
        // back still exits the reader instead of walking back through volumes.
        onStartNext={upNext ? () => navigation.replace('Reader', upNext.params) : undefined}
        onStartOver={() => {
          setFinished(false);
          void queryClient.invalidateQueries({ queryKey: ['reader-manifest'] });
          reopenAt(0);
        }}
        onBackToSeries={onBack}
      />
    );
  }

  const leadingPeer = !handoffDismissed
    ? peers.find((p) => p.position > manifest.progress.position + HANDOFF_THRESHOLD)
    : undefined;

  const common = { manifest, onBack, onFinished };
  const player =
    manifest.reader === 'comics' ? (
      <ComicsReader key={epoch} {...common} />
    ) : manifest.reader === 'text' ? (
      <TextReader key={epoch} {...common} />
    ) : (
      <AudioReader key={epoch} {...common} />
    );

  return (
    <View style={{ flex: 1 }}>
      {player}
      {restartToast && !leadingPeer ? (
        <RestartToast onDismiss={() => setRestartToast(false)} />
      ) : null}
      {leadingPeer ? (
        <View
          style={
            isTablet
              ? {
                  // Tablets centre the card under the (taller) top bar, 520 wide.
                  position: 'absolute',
                  left: 16,
                  right: 16,
                  top: insets.top + 88,
                  zIndex: 30,
                  alignItems: 'center',
                }
              : { position: 'absolute', left: 12, right: 12, top: insets.top + 64, zIndex: 30 }
          }
        >
          <View style={{ width: '100%', maxWidth: isTablet ? 520 : undefined }}>
            <HandoffCard
              deviceName={leadingPeer.deviceName ?? 'another device'}
              position={leadingPeer.position}
              lastSyncedAgo={syncedAgo(leadingPeer.updatedAt)}
              onJump={() => {
                setHandoffDismissed(true);
                reopenAt(leadingPeer.position);
              }}
              onDismiss={() => setHandoffDismissed(true)}
            />
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** Loading (mock): the blurred cover, "Opening" + title, and Cancel. */
function ReaderLoading({ params, onCancel }: { params: ReaderParams; onCancel: () => void }) {
  const { palette } = useReaderTheme();
  const insets = useSafeAreaInsets();
  const { isTablet } = useLayout();
  const android = useKitPlatform() === 'android';
  const cover = useCoverSource(params.coverUrl);
  const contentType = params.contentType ?? 'ebook';
  return (
    <View testID="reader-loading" style={{ flex: 1, backgroundColor: palette.page }}>
      <BlurredCover coverUrl={params.coverUrl} contentType={contentType} />
      <View
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 }}
      >
        <View style={{ width: isTablet ? 180 : 150 }}>
          <Cover
            uri={cover?.uri ?? null}
            title={params.title}
            type={mobileTypeOf(contentType)}
            radius={12}
          />
        </View>
        <ActivityIndicator style={{ marginTop: 28 }} color={palette.accent} />
        <Text style={[text.eyebrow, { marginTop: 12, color: palette.inkSoft }]}>Opening</Text>
        {params.title ? (
          <Text
            numberOfLines={2}
            style={{
              marginTop: 4,
              textAlign: 'center',
              fontFamily: fonts.display.semibold,
              fontSize: 20,
              color: palette.ink,
            }}
          >
            {params.title}
          </Text>
        ) : null}
      </View>
      <View
        style={{
          paddingHorizontal: 24,
          paddingBottom: Math.max(insets.bottom, 16),
          alignItems: isTablet ? 'center' : undefined,
        }}
      >
        <Pressable
          testID="reader-loading-cancel"
          accessibilityRole="button"
          onPress={onCancel}
          style={{
            height: isTablet ? 48 : 52,
            ...(isTablet ? { width: 240 } : null),
            borderRadius: isTablet && android ? 24 : 16,
            borderWidth: 1,
            borderColor: palette.line2,
            backgroundColor: withAlpha(palette.chrome, 0.7),
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 16, color: palette.ink }}>
            Cancel
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

/** Error (mock): what went wrong, the detail, Try again and Back to series. */
function ReaderError({
  status,
  contentType,
  chapter,
  offline,
  onRetry,
  onBack,
}: {
  status: number | null;
  contentType: ContentType | null;
  chapter: boolean;
  offline: boolean;
  onRetry: () => void;
  onBack: () => void;
}) {
  const t = useTokens();
  const { palette } = useReaderTheme();
  const { isTablet } = useLayout();
  const device = useDeviceNoun();
  const copy = readerErrorCopy({
    contentType,
    chapter,
    status,
    offline,
    device,
  });
  return (
    <View
      testID="reader-error"
      style={{
        flex: 1,
        justifyContent: 'center',
        paddingHorizontal: 24,
        backgroundColor: palette.page,
        ...(isTablet ? { alignItems: 'center' } : null),
      }}
    >
      <View style={{ width: '100%', maxWidth: isTablet ? 520 : undefined }}>
        <AlertTriangle size={32} color={t.err} />
        <Text
          style={{
            marginTop: 16,
            fontFamily: fonts.display.semibold,
            fontSize: 24,
            color: palette.ink,
          }}
        >
          {copy.title}
        </Text>
        <Text
          testID="reader-error-body"
          style={[text.body, { marginTop: 8, color: palette.inkSoft }]}
        >
          {copy.body}
        </Text>
        {!offline && status ? (
          <Text
            testID="reader-error-detail"
            style={{
              marginTop: 12,
              fontFamily: fonts.mono.regular,
              fontSize: 12,
              color: palette.inkSoft,
            }}
          >
            {`Error ${status}`}
          </Text>
        ) : null}
        <View style={{ marginTop: 24, gap: 10 }}>
          <Pressable
            testID="reader-error-retry"
            accessibilityRole="button"
            onPress={onRetry}
            style={{
              height: 52,
              borderRadius: 16,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: t.primary,
            }}
          >
            <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 16, color: t.primaryFg }}>
              Try again
            </Text>
          </Pressable>
          <Pressable
            testID="reader-error-back"
            accessibilityRole="button"
            onPress={onBack}
            style={{
              height: 52,
              borderRadius: 16,
              borderWidth: 1,
              borderColor: palette.line2,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 16, color: palette.ink }}>
              Back
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

/**
 * The stored manifest of a finished offline download for these route params,
 * looked up while `enabled`. `done` is false until the disk lookup settles.
 */
function useStoredManifest(
  params: ReaderManifestParams,
  enabled: boolean,
): { done: boolean; manifest: ReaderManifest | null } {
  const lookup = `${params.fileId ?? ''}:${params.volumeId ?? ''}`;
  const [found, setFound] = useState<{ lookup: string; manifest: ReaderManifest | null } | null>(
    null,
  );
  const fileId = params.fileId;
  const volumeId = params.volumeId;
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const p: ReaderManifestParams = {};
    if (fileId !== undefined) p.fileId = fileId;
    else if (volumeId !== undefined) p.volumeId = volumeId;
    void loadOfflineManifest(p)
      .catch(() => null)
      .then((manifest) => {
        if (alive) setFound({ lookup, manifest });
      });
    return () => {
      alive = false;
    };
  }, [enabled, lookup, fileId, volumeId]);
  const settled = found !== null && found.lookup === lookup;
  return { done: settled, manifest: settled ? found.manifest : null };
}

/**
 * Keep the stored manifest of an already-downloaded readable current: when the
 * server's manifest arrives for a readable with a finished offline copy, store
 * it (copies downloaded before manifests were stored get one this way). Once
 * per readable per open; later progress is mirrored by `useReadingProgress`.
 */
function useRefreshStoredManifest(manifest: ReaderManifest | undefined) {
  const offline = useOfflineSource(manifest?.readableKey ?? '');
  const written = useRef(new Set<string>());
  useEffect(() => {
    if (!manifest || offline === null || written.current.has(manifest.readableKey)) return;
    written.current.add(manifest.readableKey);
    void writeStoredReaderManifest(manifest);
  }, [manifest, offline]);
}

/**
 * Full-screen reader route. Reads `volumeId` / `fileId` (+ optional cover and
 * title for the loading screen), fetches the manifest, and renders loading,
 * error, or the player inside a reader-theme provider for its reader kind.
 * The reader follows the app's light/dark mode by default (Match system).
 */
/**
 * The Reader is a native full-screen modal on iOS, outside the app's side
 * padding: pad by the notch-side insets, on the reader page colour.
 */
export function ReaderSides({ children }: { children: ReactNode }) {
  // The Reader is a native iOS modal: it measures its own insets (see OwnWindowInsets).
  return (
    <OwnWindowInsets>
      <ReaderSidesPad>{children}</ReaderSidesPad>
    </OwnWindowInsets>
  );
}

function ReaderSidesPad({ children }: { children: ReactNode }) {
  const { palette } = useReaderTheme();
  const pad = useNativeModalSidePadding();
  return (
    <View testID="reader-sides" style={[{ flex: 1, backgroundColor: palette.page }, pad]}>
      {children}
    </View>
  );
}

export default function Reader() {
  const route = useRoute<RouteProp<LibraryStackParamList, 'Reader'>>();
  const navigation = useNavigation<NativeStackNavigationProp<LibraryStackParamList>>();
  const online = useIsOnline();
  const [onBack] = useState(() => () => navigation.goBack());

  const routeParams: ReaderParams = route.params ?? {};
  const params: ReaderManifestParams = {};
  if (routeParams.volumeId !== undefined) params.volumeId = Number(routeParams.volumeId);
  else if (routeParams.fileId !== undefined) params.fileId = Number(routeParams.fileId);

  const q = useReaderManifest(params);
  useRefreshStoredManifest(q.data);
  // Offline the query pauses (it never errors), so a downloaded copy opens from
  // the manifest stored with it; so does a failed request, and a slow one once
  // MANIFEST_FALLBACK_MS passes (a flaky connection shouldn't hold a
  // downloaded volume hostage). The disk lookup runs up front so the timer
  // only arms when there is something to fall back to.
  const paused = q.fetchStatus === 'paused';
  const stored = useStoredManifest(params, true);
  const [slow, setSlow] = useState(false);
  const canFallBack = !q.data && stored.manifest !== null;
  useEffect(() => {
    if (!canFallBack) return;
    const t = setTimeout(() => setSlow(true), MANIFEST_FALLBACK_MS);
    return () => clearTimeout(t);
  }, [canFallBack]);
  const needStored = !q.data && (paused || !online || q.isError || slow);
  const manifest = q.data ?? (needStored ? stored.manifest : null);

  if (manifest) {
    return (
      <ReaderThemeProvider kind={manifest.reader} initialThemeKey={seedTheme(manifest.contentType)}>
        <ReaderStatusBar />
        <ReaderSides>
          <ReaderSurface manifest={manifest} onBack={onBack} />
        </ReaderSides>
      </ReaderThemeProvider>
    );
  }

  const failed = q.isError || (needStored && stored.done);
  if (!failed) {
    return (
      <ReaderThemeProvider>
        <ReaderStatusBar />
        <ReaderSides>
          <ReaderLoading params={routeParams} onCancel={onBack} />
        </ReaderSides>
      </ReaderThemeProvider>
    );
  }

  return (
    <ReaderThemeProvider>
      <ReaderStatusBar />
      <ReaderSides>
        <ReaderError
          status={errorStatus(q.error)}
          contentType={routeParams.contentType ? mobileTypeOf(routeParams.contentType) : null}
          chapter={routeParams.unit === 'chapter'}
          offline={!online || paused}
          onRetry={() => void q.refetch()}
          onBack={onBack}
        />
      </ReaderSides>
    </ReaderThemeProvider>
  );
}
