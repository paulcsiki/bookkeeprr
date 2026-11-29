import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import Pdf from 'react-native-pdf';
import { useAuth } from '@/auth/AuthContext';
import { useOfflineSource, toFileUri } from '@/state/readerDownloadsStore';
import { resolveOffline } from './lib/offline-download';
import { useReadingProgress } from '@/api/hooks/useReadingProgress';
import { useReadingHeartbeat } from '@/api/hooks/useReadingHeartbeat';
import { parseReadableKey, type ReaderBookmark, type ReaderManifest } from '@/api/schemas';
import { fonts } from '@/theme/typography';
import { useReaderTheme } from './ReaderThemeContext';
import { ReaderChrome } from './ReaderChrome';
import { ProgressRail } from './ProgressRail';
import { ContentsSheet, type ContentsRow } from './ContentsSheet';
import { DisplaySheet, type ReaderFit } from './DisplaySheet';
import { loadReaderSettings, saveReaderSettings } from './lib/reader-settings';
import { LightOverlay } from './LightOverlay';
import { readerTitle, useReaderCommon } from './useReaderCommon';
import { pageToPosition, positionToPage } from './lib/position';
import { currentTocIndex, navigableToc } from './lib/toc';
import { matchesPages } from './lib/bookmarks';

export interface PdfReaderProps {
  manifest: ReaderManifest;
  /** Leave the reader (the top bar's back button). */
  onBack: () => void;
  /** "Mark finished" on the last page; progress 1 is committed first. */
  onFinished?: (() => void) | undefined;
}

/** Derive the libraryFileId a `page:file:<id>` readableKey addresses. */
function fileIdOf(readableKey: string): number {
  const parsed = parseReadableKey(readableKey);
  return parsed.kind === 'page' ? parsed.fileId : -1;
}

/**
 * The PDF reader: a native `react-native-pdf` view pulling the file from the
 * bearer-authed `/api/reader/pdf/<fileId>` route (or the offline copy) inside
 * the shared chrome. Contents come from the PDF outline (`manifest.toc`
 * entries with a `page`, nested by `depth`); bookmarks are pages. A PDF
 * scrolls natively, so there is no "next past the end": the last page offers
 * "Mark finished" in the bottom bar instead.
 */
export function PdfReader({ manifest, onBack, onFinished }: PdfReaderProps) {
  const { palette } = useReaderTheme();
  const { state } = useAuth();
  const token = state.status === 'authenticated' ? state.creds.token : '';
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';

  const fileId = useMemo(() => fileIdOf(manifest.readableKey), [manifest.readableKey]);

  // Prefer react-native-pdf's authoritative page count over the server's
  // tail-scan heuristic, which can under-count linearized PDFs.
  const [nativeTotal, setNativeTotal] = useState<number | null>(null);
  const pageCount = Math.max(1, nativeTotal ?? manifest.pageCount ?? 1);

  const { progress, commit, syncState } = useReadingProgress(
    manifest.readableKey,
    {
      seriesId: manifest.seriesId,
      volumeId: manifest.volumeId ?? null,
      contentType: manifest.contentType,
    },
    manifest.progress,
  );
  const ui = useReaderCommon(manifest, syncState);

  const seedIdx = (() => {
    const loc = progress?.locator;
    if (loc && 'page' in loc) return Math.min(Math.max(0, Math.floor(loc.page)), pageCount - 1);
    return positionToPage(progress?.position ?? 0, pageCount);
  })();
  const [idx, setIdx] = useState(seedIdx);

  // Fit: the whole page (default) or fill the width and scroll. Saved in the
  // text bundle (PDF is a text-kind reader on both platforms).
  const [fit, setFitState] = useState<ReaderFit>('height');
  useEffect(() => {
    let cancelled = false;
    void loadReaderSettings('text').then((s) => {
      if (!cancelled && s.fit !== undefined) setFitState(s.fit);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const setFit = useCallback((v: ReaderFit) => {
    setFitState(v);
    saveReaderSettings('text', { fit: v });
  }, []);

  const idxRef = useRef(idx);
  idxRef.current = idx;
  const lastUnitPageRef = useRef(idx);
  const getPageUnitDelta = useCallback((): number => {
    const delta = idxRef.current - lastUnitPageRef.current;
    if (delta <= 0) return 0;
    lastUnitPageRef.current = idxRef.current;
    return delta;
  }, []);
  useReadingHeartbeat({
    isActive: true,
    getUnitDelta: getPageUnitDelta,
    readableKey: manifest.readableKey,
  });

  const offlinePaths = useOfflineSource(manifest.readableKey);
  // A broken offline copy (deleted file, partial write) falls back once to the
  // server; a load that still fails shows an error with Try again and Back
  // instead of an empty backdrop.
  const [skipOffline, setSkipOffline] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const local = skipOffline ? undefined : offlinePaths?.[0];
  // Read through a ref: the document is fetched once, so a token refresh
  // (P-12) must not reload it; a retry or another file uses the current one.
  const tokenRef = useRef(token);
  tokenRef.current = token;
  const source = useMemo(() => {
    if (local) return { uri: toFileUri(resolveOffline(local)) };
    return {
      uri: `${serverUrl}/api/reader/pdf/${fileId}`,
      headers: { Authorization: `Bearer ${tokenRef.current}` },
    };
    // `attempt` rebuilds it on Try again (with the current token).
  }, [local, serverUrl, fileId, attempt]);
  const onError = useCallback(() => {
    if (local) setSkipOffline(true);
    else setFailed(true);
  }, [local]);
  const retry = useCallback(() => {
    setFailed(false);
    setAttempt((n) => n + 1);
  }, []);

  // react-native-pdf reports 1-based pages with the running total.
  const onPageChanged = useCallback(
    (page: number, total: number) => {
      const count = Math.max(1, total);
      setNativeTotal((prev) => (count > (prev ?? 0) ? count : prev));
      const zero = Math.min(Math.max(0, page - 1), count - 1);
      setIdx(zero);
      commit(pageToPosition(zero, count), { page: zero });
    },
    [commit],
  );

  const onLoadComplete = useCallback((numberOfPages: number) => {
    if (numberOfPages > 0) setNativeTotal(numberOfPages);
  }, []);

  const goIdx = useCallback(
    (n: number) => {
      const clamped = Math.min(Math.max(0, n), pageCount - 1);
      setIdx(clamped);
      commit(pageToPosition(clamped, pageCount), { page: clamped });
    },
    [commit, pageCount],
  );

  const position = pageToPosition(idx, pageCount);
  const atEnd = idx >= pageCount - 1;
  const toc = useMemo(() => navigableToc(manifest), [manifest]);
  const tocIdx = currentTocIndex(toc, idx);
  const chapterLabel = tocIdx >= 0 ? toc[tocIdx]?.label : undefined;
  const rows: ContentsRow[] = toc.map((e, i) => ({
    label: e.label,
    depth: e.depth,
    detail: `p. ${e.target + 1}`,
    state: i === tocIdx ? 'current' : i < tocIdx ? 'past' : 'future',
  }));
  const ticks = toc.filter((e) => e.depth === 0).map((e) => pageToPosition(e.target, pageCount));
  const pagesLeft = pageCount - 1 - idx;

  const matcher = matchesPages([idx]);
  const toggleBookmark = () =>
    ui.toggleBookmark(matcher, () => ({
      position,
      locator: { page: idx },
      label: `Page ${idx + 1}`,
      excerpt: chapterLabel ?? null,
    }));

  const finish = () => {
    commit(1, { page: pageCount - 1 });
    onFinished?.();
  };

  return (
    <View testID="reader-text" style={{ flex: 1, backgroundColor: palette.backdrop }}>
      <View testID="reader-pdf" style={{ flex: 1 }}>
        {failed ? (
          <View
            testID="reader-pdf-error"
            style={{
              flex: 1,
              alignItems: 'center',
              justifyContent: 'center',
              padding: 32,
              gap: 16,
            }}
          >
            <Text
              style={{
                fontFamily: fonts.sans.semibold,
                fontSize: 16,
                color: palette.ink,
                textAlign: 'center',
              }}
            >
              Couldn&apos;t open this PDF
            </Text>
            <Text
              style={{
                fontFamily: fonts.sans.regular,
                fontSize: 14,
                lineHeight: 20,
                color: palette.inkSoft,
                textAlign: 'center',
              }}
            >
              The server may be unreachable, or the file may be missing or damaged.
            </Text>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <Pressable
                testID="reader-pdf-retry"
                accessibilityRole="button"
                onPress={retry}
                style={{
                  height: 40,
                  borderRadius: 999,
                  paddingHorizontal: 18,
                  justifyContent: 'center',
                  backgroundColor: palette.accent,
                }}
              >
                <Text
                  style={{ fontFamily: fonts.sans.semibold, fontSize: 14, color: palette.page }}
                >
                  Try again
                </Text>
              </Pressable>
              <Pressable
                testID="reader-pdf-back"
                accessibilityRole="button"
                onPress={onBack}
                style={{
                  height: 40,
                  borderRadius: 999,
                  paddingHorizontal: 18,
                  justifyContent: 'center',
                  borderWidth: 1,
                  borderColor: palette.inkSoft,
                }}
              >
                <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 14, color: palette.ink }}>
                  Back
                </Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <Pdf
            // A fit change remounts the view at the current page.
            key={`${attempt}-${fit}`}
            page={idx + 1}
            // react-native-pdf: 0 fits the width, 2 fits the whole page.
            fitPolicy={fit === 'width' ? 0 : 2}
            source={source}
            onLoadComplete={onLoadComplete}
            onPageChanged={onPageChanged}
            onPageSingleTap={ui.toggleChrome}
            // react-native-pdf defaults trustAllCerts=true, which routes the
            // Android download through blob-util's unsafe OkHttp client and fails
            // the load on blob-util 0.24.x. Validate certs instead.
            trustAllCerts={false}
            onError={onError}
            style={{ flex: 1, backgroundColor: palette.backdrop }}
          />
        )}
      </View>
      <LightOverlay />
      <ReaderChrome
        show={ui.chrome}
        title={readerTitle(manifest)}
        subtitle={chapterLabel ?? manifest.author ?? undefined}
        save={ui.save}
        onSaveInfo={ui.onSaveInfo}
        onBack={onBack}
        onContents={() => ui.setSheet('contents')}
        bookmarked={ui.bookmarks.some(matcher)}
        onBookmark={toggleBookmark}
        onDisplay={() => ui.setSheet('display')}
        center={
          atEnd && onFinished ? (
            <Pressable
              testID="reader-pdf-finish"
              accessibilityRole="button"
              onPress={finish}
              style={{
                height: 32,
                borderRadius: 999,
                paddingHorizontal: 14,
                justifyContent: 'center',
                backgroundColor: palette.accent,
              }}
            >
              <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 13, color: palette.page }}>
                Mark finished
              </Text>
            </Pressable>
          ) : (
            <Text style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: palette.inkSoft }}>
              {Math.round(position * 100)}%
            </Text>
          )
        }
        rail={
          <ProgressRail
            position={position}
            ticks={ticks}
            leftLabel={`Page ${idx + 1} of ${pageCount}`}
            rightLabel={`${Math.round(position * 100)}% · ${pagesLeft} ${pagesLeft === 1 ? 'page' : 'pages'} left`}
            onScrub={(p) => goIdx(positionToPage(p, pageCount))}
          />
        }
      />
      <ContentsSheet
        open={ui.sheet === 'contents'}
        onClose={() => ui.setSheet(null)}
        title={manifest.title}
        chaptersLabel="Contents"
        variant="text"
        rows={rows}
        onJump={(i) => {
          goIdx(toc[i]?.target ?? 0);
          ui.setSheet(null);
        }}
        bookmarks={ui.bookmarks}
        onJumpBookmark={(b: ReaderBookmark) => {
          goIdx(
            b.locator && 'page' in b.locator
              ? b.locator.page
              : positionToPage(b.position, pageCount),
          );
          ui.setSheet(null);
        }}
        onDeleteBookmark={ui.deleteBookmark}
      />
      <DisplaySheet
        open={ui.sheet === 'display'}
        onClose={() => ui.setSheet(null)}
        fitOptions={{ fit, setFit }}
      />
      {ui.toast.node}
    </View>
  );
}
