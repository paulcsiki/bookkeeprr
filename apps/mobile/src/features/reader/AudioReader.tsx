import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, View, Text, Pressable, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import TrackPlayer, {
  Event,
  useProgress,
  useActiveTrack,
  usePlaybackState,
  useTrackPlayerEvents,
  State,
} from 'react-native-track-player';
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  List,
  Moon,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
} from 'lucide-react-native';
import { useAuth } from '@/auth/AuthContext';
import { useOfflineSource } from '@/state/readerDownloadsStore';
import {
  setNowPlaying,
  setPlayerOpen,
  updateNowPlaying,
  useNowPlaying,
} from '@/state/nowPlayingStore';
import { useReadingProgress } from '@/api/hooks/useReadingProgress';
import { useReadingHeartbeat } from '@/api/hooks/useReadingHeartbeat';
import type { ReaderBookmark, ReaderManifest } from '@/api/schemas';
import { Cover, useKitPlatform } from '@/components/kit';
import { useLayout } from '@/responsive/useLayout';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { withAlpha } from '@/theme/color';
import { READER_DIM_OVERLAY } from '@/theme/reader-themes';
import { useReaderTheme } from './ReaderThemeContext';
import { ReaderIconButton } from './ReaderChrome';
import { SaveDot } from './SaveDot';
import { ReaderSlider } from './ReaderSlider';
import { ContentsSheet, type ContentsRow } from './ContentsSheet';
import { PlaybackSheet } from './PlaybackSheet';
import { AudioChapterList } from './AudioChapterList';
import { BlurredCover, mobileTypeOf, useCoverSource } from './BlurredCover';
import { useReaderCommon } from './useReaderCommon';
import { audioPosition } from './lib/position';
import {
  chapterBounds,
  chapterIndexAt,
  hoursMinutes,
  mmss,
  nextSpeed,
  type AudioChapter,
  type SleepChoice,
} from './lib/audio-chapters';
import { matchesNear } from './lib/bookmarks';
import { loadReaderSettings, saveReaderSettings } from './lib/reader-settings';
import { globalToTrack, trackToGlobal, type TimelineTrack } from './lib/audio-timeline';
import { artworkFor, buildQueue, setupTrackPlayer } from './lib/track-player-setup';

export interface AudioReaderProps {
  manifest: ReaderManifest;
  /** Minimize the player (back to the app; playback continues in the mini player). */
  onBack: () => void;
  /** The last track ended; progress 1 has been committed. */
  onFinished?: (() => void) | undefined;
}

/** The three bouncing bars on the cover while playing (mock `.eq`). */
function Equalizer() {
  const t = useTokens();
  const bars = useRef([0, 1, 2].map(() => new Animated.Value(0.35))).current;
  useEffect(() => {
    const loops = bars.map((v, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 150),
          Animated.timing(v, { toValue: 1, duration: 450, useNativeDriver: true }),
          Animated.timing(v, { toValue: 0.35, duration: 450, useNativeDriver: true }),
        ]),
      ),
    );
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [bars]);
  return (
    <View
      testID="reader-audio-eq"
      pointerEvents="none"
      style={{
        position: 'absolute',
        right: 12,
        bottom: 12,
        height: 24,
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: 3,
        borderRadius: 999,
        paddingHorizontal: 8,
        paddingVertical: 6,
        backgroundColor: withAlpha(READER_DIM_OVERLAY, 0.6),
      }}
    >
      {bars.map((v, i) => (
        <Animated.View
          key={i}
          style={{
            width: 3,
            height: 12,
            borderRadius: 2,
            backgroundColor: t.switchThumb,
            transform: [{ scaleY: v }],
          }}
        />
      ))}
    </View>
  );
}

/** A round skip button with its interval printed inside the arrow. */
function SkipButton({
  back,
  seconds,
  onPress,
  testID,
}: {
  back: boolean;
  seconds: number;
  onPress: () => void;
  testID: string;
}) {
  const { palette } = useReaderTheme();
  const Icon = back ? RotateCcw : RotateCw;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`${back ? 'Back' : 'Forward'} ${seconds} seconds`}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 56,
        height: 56,
        borderRadius: 28,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? palette.chrome2 : undefined,
      })}
    >
      <Icon size={32} strokeWidth={1.6} color={palette.ink} />
      <Text
        style={{
          position: 'absolute',
          fontFamily: fonts.mono.medium,
          fontSize: 10,
          color: palette.ink,
        }}
      >
        {seconds}
      </Text>
    </Pressable>
  );
}

/**
 * The audiobook player (mock `AudioView`). The volume's tracks form one
 * timeline in `react-native-track-player` (bearer-authed or offline files);
 * the global position maps to and from the active track via
 * `audio-timeline.ts`. Shows a blurred cover backdrop, the chapter scrubber
 * with time left in the chapter and the book, speed / skip / play / sleep
 * transport, Chapters and Playback sheets, and a bookmark button.
 *
 * Minimize leaves the player; playback continues and the mini player takes
 * over. Reopening the book that is already loaded keeps the native queue
 * instead of resetting it. When the last track ends, progress 1 is committed
 * and `onFinished` is called. Lock-screen controls come from the playback
 * service registered in `track-player-setup.ts`.
 */
export function AudioReader({ manifest, onBack, onFinished }: AudioReaderProps) {
  const t = useTokens();
  const { palette } = useReaderTheme();
  const insets = useSafeAreaInsets();
  const { isTablet, twoPane, width: layoutW, height: layoutH } = useLayout();
  const tallTwoPane = twoPane && layoutH > layoutW * 1.15;
  const android = useKitPlatform() === 'android';
  const { state } = useAuth();
  const token = state.status === 'authenticated' ? state.creds.token : '';
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';

  const tracks = useMemo(() => manifest.tracks ?? [], [manifest.tracks]);
  const timeline: TimelineTrack[] = useMemo(
    () => tracks.map((tr) => ({ durationSec: tr.durationSec })),
    [tracks],
  );
  const totalSec = useMemo(() => {
    if (manifest.totalSec != null && manifest.totalSec > 0) return manifest.totalSec;
    return timeline.reduce(
      (acc, tr) => acc + (tr.durationSec && tr.durationSec > 0 ? tr.durationSec : 0),
      0,
    );
  }, [manifest.totalSec, timeline]);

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

  const seedSec = (() => {
    const loc = progress?.locator;
    if (loc && 'sec' in loc) return loc.sec;
    return (progress?.position ?? 0) * totalSec;
  })();

  const [rate, setRateState] = useState(1);
  const [skipBack, setSkipBackState] = useState(15);
  const [skipForward, setSkipForwardState] = useState(30);
  const [followChapter, setFollowState] = useState(true);
  const [sleep, setSleepState] = useState<SleepChoice>(null);
  const [sleepLeftSec, setSleepLeftSec] = useState<number | null>(null);
  const [sleepChapter, setSleepChapter] = useState<number | null>(null);

  // Hydrate the persisted playback settings; the rate is applied to the player.
  // The sleep timer is deliberately session-scoped.
  useEffect(() => {
    let cancelled = false;
    void loadReaderSettings('audio').then((s) => {
      if (cancelled) return;
      if (s.rate !== undefined) {
        setRateState(s.rate);
        void TrackPlayer.setRate(s.rate);
      }
      if (s.skipBack !== undefined) setSkipBackState(s.skipBack);
      if (s.skipForward !== undefined) setSkipForwardState(s.skipForward);
      if (s.followChapter !== undefined) setFollowState(s.followChapter);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const setRate = useCallback((r: number) => {
    setRateState(r);
    void TrackPlayer.setRate(r);
    saveReaderSettings('audio', { rate: r });
  }, []);
  const setSkipBack = useCallback((s: number) => {
    setSkipBackState(s);
    saveReaderSettings('audio', { skipBack: s });
    updateNowPlaying({ skipBack: s });
  }, []);
  const setSkipForward = useCallback((s: number) => {
    setSkipForwardState(s);
    saveReaderSettings('audio', { skipForward: s });
  }, []);
  const setFollowChapter = useCallback((v: boolean) => {
    setFollowState(v);
    saveReaderSettings('audio', { followChapter: v });
  }, []);

  // Chapters: explicit marks, else one per track.
  const trackStarts = useMemo(() => {
    const starts: number[] = [];
    let acc = 0;
    for (const tr of timeline) {
      starts.push(acc);
      acc += tr.durationSec && tr.durationSec > 0 ? tr.durationSec : 0;
    }
    return starts;
  }, [timeline]);
  const chapters: AudioChapter[] = useMemo(() => {
    if (manifest.chapters && manifest.chapters.length > 0) {
      return manifest.chapters.map((c) => ({ title: c.title, sec: c.startSec ?? 0 }));
    }
    return tracks.map((tr, i) => ({
      title: tr.title ?? `Track ${i + 1}`,
      sec: trackStarts[i] ?? 0,
    }));
  }, [manifest.chapters, tracks, trackStarts]);

  // Build the queue once per readable/auth, unless this book is already loaded
  // (reopened from the mini player): then keep playing where it is. The latest
  // values are read through a ref so a stale closure cannot enqueue the wrong
  // queue. All native calls are mocked in jest.
  const offlinePaths = useOfflineSource(manifest.readableKey);
  const enqueueRef = useRef({
    manifest,
    timeline,
    seedSec,
    offlinePaths,
    chapters,
    totalSec,
    skipBack,
  });
  enqueueRef.current = { manifest, timeline, seedSec, offlinePaths, chapters, totalSec, skipBack };
  const loadedPathsRef = useRef<string[] | null | undefined>(undefined);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const cur = enqueueRef.current;
      const playing = useNowPlaying.getState().current;
      const sameBook = playing?.readableKey === cur.manifest.readableKey;
      const sameSource = loadedPathsRef.current === cur.offlinePaths;
      await setupTrackPlayer();
      if (cancelled) return;
      if (!(sameBook && (loadedPathsRef.current === undefined || sameSource))) {
        // A switch to the offline copy mid-session resumes at the current spot.
        const resumeAt =
          sameBook && loadedPathsRef.current !== undefined ? globalSecRef.current : cur.seedSec;
        await TrackPlayer.reset();
        const queue = buildQueue(cur.manifest, serverUrl, token, cur.offlinePaths);
        await TrackPlayer.add(queue);
        if (cancelled) return;
        // Lock-screen / notification artwork, filled in once the cover is on
        // disk (the native player can't send the bearer for /api/img).
        void artworkFor(cur.manifest, serverUrl, token, cur.offlinePaths).then(async (art) => {
          if (!art || cancelled) return;
          for (let i = 0; i < queue.length; i++) {
            await TrackPlayer.updateMetadataForTrack(i, { artwork: art }).catch(() => undefined);
          }
        });
        const point = globalToTrack(cur.timeline, resumeAt);
        if (point.trackIdx > 0) await TrackPlayer.skip(point.trackIdx);
        await TrackPlayer.seekTo(point.offsetSec);
      }
      loadedPathsRef.current = cur.offlinePaths;
      setNowPlaying({
        readableKey: cur.manifest.readableKey,
        volumeId: cur.manifest.volumeId ?? null,
        seriesId: cur.manifest.seriesId,
        contentType: cur.manifest.contentType,
        title: cur.manifest.title,
        coverUrl: cur.manifest.coverUrl ?? null,
        timeline: cur.timeline.map((tr) => tr.durationSec),
        trackIds: (cur.manifest.tracks ?? []).map((tr) => `track-${tr.fileId}`),
        chapters: cur.chapters,
        totalSec: cur.totalSec,
        skipBack: cur.skipBack,
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [manifest.readableKey, serverUrl, token, offlinePaths]);

  // The mini player hides while the full player is on screen.
  useEffect(() => {
    setPlayerOpen(true);
    return () => setPlayerOpen(false);
  }, []);

  const activeTrack = useActiveTrack();
  const activeIdx = useMemo(() => {
    if (!activeTrack) return 0;
    const i = tracks.findIndex((tr) => `track-${tr.fileId}` === activeTrack.id);
    return i >= 0 ? i : 0;
  }, [activeTrack, tracks]);

  // Native playback state (follows lock-screen play/pause too).
  const playbackState = usePlaybackState();
  const playing = playbackState.state === State.Playing;

  const { position: trackPos } = useProgress(500);
  const globalSec = trackToGlobal(timeline, activeIdx, trackPos);
  const globalSecRef = useRef(globalSec);
  globalSecRef.current = globalSec;
  const position = audioPosition(globalSec, totalSec);

  // Commit roughly every 4 s of playback. Until the resume seek lands, 0 is
  // the player's default, not the user's: never commit it on open.
  const lastCommitRef = useRef(0);
  useEffect(() => {
    if (!playing && globalSec <= 0) return;
    const now = Date.now();
    if (now - lastCommitRef.current < 4000) return;
    lastCommitRef.current = now;
    commit(position, { sec: globalSec });
  }, [position, globalSec, commit, playing]);

  // Reading-stats heartbeat: whole listened minutes since the last beat.
  const lastUnitSecRef = useRef(globalSec);
  const getAudioUnitDelta = useCallback((): number => {
    const advanced = globalSecRef.current - lastUnitSecRef.current;
    if (advanced <= 0) {
      lastUnitSecRef.current = globalSecRef.current;
      return 0;
    }
    const minutes = Math.floor(advanced / 60);
    if (minutes > 0) lastUnitSecRef.current += minutes * 60;
    return minutes;
  }, []);
  useReadingHeartbeat({
    isActive: playing,
    getUnitDelta: getAudioUnitDelta,
    readableKey: manifest.readableKey,
  });

  // The last track ended: the book is finished.
  const finishedRef = useRef(false);
  useTrackPlayerEvents([Event.PlaybackQueueEnded], () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    commit(1, { sec: totalSec });
    onFinished?.();
  });

  const togglePlay = useCallback(() => {
    if (playing) void TrackPlayer.pause();
    else void TrackPlayer.play();
  }, [playing]);

  const seekToGlobal = useCallback(
    (sec: number) => {
      const target = Math.max(0, Math.min(totalSec, sec));
      const point = globalToTrack(timeline, target);
      void (async () => {
        if (point.trackIdx !== activeIdx) await TrackPlayer.skip(point.trackIdx);
        await TrackPlayer.seekTo(point.offsetSec);
      })();
      commit(audioPosition(target, totalSec), { sec: target });
      lastCommitRef.current = Date.now();
    },
    [totalSec, timeline, activeIdx, commit],
  );
  const skipBy = useCallback(
    (delta: number) => seekToGlobal(globalSec + delta),
    [seekToGlobal, globalSec],
  );

  // Sleep timer: minutes count down; "end of chapter" pauses when the chapter
  // it was armed in ends.
  const chapterIdx = chapterIndexAt(chapters, globalSec);
  const setSleep = useCallback(
    (s: SleepChoice) => {
      setSleepState(s);
      setSleepLeftSec(typeof s === 'number' ? s * 60 : null);
      setSleepChapter(s === 'chapter' ? chapterIdx : null);
      if (s !== null) {
        ui.toast.show(
          s === 'chapter' ? 'Stops at the end of this chapter' : `Stops in ${s} minutes`,
        );
      }
    },
    [chapterIdx, ui.toast],
  );
  useEffect(() => {
    if (sleepLeftSec === null) return;
    if (sleepLeftSec <= 0) {
      void TrackPlayer.pause();
      setSleepState(null);
      setSleepLeftSec(null);
      return;
    }
    const id = setTimeout(() => setSleepLeftSec((s) => (s === null ? null : s - 1)), 1000);
    return () => clearTimeout(id);
  }, [sleepLeftSec]);
  useEffect(() => {
    if (sleepChapter === null || chapterIdx === sleepChapter) return;
    void TrackPlayer.pause();
    setSleepState(null);
    setSleepChapter(null);
  }, [chapterIdx, sleepChapter]);

  const chapter = chapters[chapterIdx];
  const { start: chStart, len: chLen } = chapterBounds(chapters, chapterIdx, totalSec);
  const chPos = Math.max(0, Math.min(chLen, globalSec - chStart));
  const leftInBook = Math.max(0, totalSec - globalSec) / rate;

  const rows: ContentsRow[] = chapters.map((c, i) => {
    const b = chapterBounds(chapters, i, totalSec);
    return {
      label: c.title,
      detail: i === chapterIdx ? `${mmss(b.len - chPos)} left` : mmss(b.len),
      state: i === chapterIdx ? 'current' : i < chapterIdx ? 'past' : 'future',
    };
  });

  const matcher = matchesNear(position, totalSec > 0 ? 10 / totalSec : 0);
  const bookmarked = ui.bookmarks.some(matcher);
  const toggleBookmark = () =>
    ui.toggleBookmark(matcher, () => ({
      position,
      locator: { sec: Math.round(globalSec) },
      label: `${chapter?.title ?? 'Chapter'} · ${mmss(chPos)}`,
      excerpt: manifest.title,
    }));

  // Fit the cover into the space left above the controls (max 250 wide on phone,
  // max 380 wide in a tall two-pane portrait column such as 13" iPad portrait).
  const [coverBox, setCoverBox] = useState({ w: 250, h: 375 });
  const onCoverArea = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    const w = Math.max(80, Math.min(250, width, (height * 2) / 3));
    setCoverBox({ w, h: (w * 3) / 2 });
  };
  const [tallCoverBox, setTallCoverBox] = useState({ w: 340, h: 510 });
  const onTallCoverArea = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    const w = Math.max(160, Math.min(380, width, (height * 2) / 3));
    setTallCoverBox({ w, h: (w * 3) / 2 });
  };
  const coverSource = useCoverSource(manifest.coverUrl);

  const sleepLabel =
    sleep === 'chapter' ? 'Ch.' : sleepLeftSec !== null ? `${Math.ceil(sleepLeftSec / 60)}m` : '';
  const type = mobileTypeOf(manifest.contentType);

  const sliderBlock = (
    <View style={{ marginTop: 16 }}>
      <ReaderSlider
        testID="reader-rail"
        thumbTestID="reader-rail-thumb"
        value={chLen > 0 ? chPos / chLen : 0}
        accessibilityLabel="Position in chapter"
        accessibilityValueText={`${mmss(chPos)} of ${mmss(chLen)}`}
        onRelease={(p) => seekToGlobal(chStart + p * chLen)}
      />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
        <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: palette.inkSoft }}>
          {mmss(chPos)}
        </Text>
        <Text
          testID="reader-audio-left"
          numberOfLines={1}
          style={{
            flexShrink: 1,
            fontFamily: fonts.mono.regular,
            fontSize: 11.5,
            color: palette.inkSoft,
          }}
        >
          {Math.round(position * 100)}% · {hoursMinutes(leftInBook)} left in book
        </Text>
        <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: palette.inkSoft }}>
          -{mmss((chLen - chPos) / rate)}
        </Text>
      </View>
    </View>
  );

  const transportRow = (
    <View
      style={{
        marginTop: 16,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}
    >
      <Pressable
        testID="reader-audio-speed"
        accessibilityRole="button"
        accessibilityLabel={`Speed ${rate} times. Change speed`}
        onPress={() => setRate(nextSpeed(rate))}
        style={{
          height: 40,
          minWidth: 52,
          borderRadius: 999,
          borderWidth: 1,
          borderColor: palette.line2,
          paddingHorizontal: 8,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text style={{ fontFamily: fonts.mono.medium, fontSize: 13, color: palette.ink }}>
          {rate}×
        </Text>
      </Pressable>
      <SkipButton
        testID="reader-audio-back15"
        back
        seconds={skipBack}
        onPress={() => skipBy(-skipBack)}
      />
      <Pressable
        testID="reader-audio-playpause"
        accessibilityRole="button"
        accessibilityLabel={playing ? 'Pause' : 'Play'}
        onPress={togglePlay}
        style={({ pressed }) => ({
          width: 76,
          height: 76,
          borderRadius: 38,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: palette.accent,
          transform: [{ scale: pressed ? 0.95 : 1 }],
          shadowColor: t.scrim,
          shadowOpacity: 0.4,
          shadowRadius: 16,
          shadowOffset: { width: 0, height: 8 },
          elevation: 8,
        })}
      >
        {playing ? (
          <Pause size={32} color={t.primaryFg} fill={t.primaryFg} />
        ) : (
          <Play size={32} color={t.primaryFg} fill={t.primaryFg} style={{ marginLeft: 4 }} />
        )}
      </Pressable>
      <SkipButton
        testID="reader-audio-fwd30"
        back={false}
        seconds={skipForward}
        onPress={() => skipBy(skipForward)}
      />
      <Pressable
        testID="reader-audio-sleep-btn"
        accessibilityRole="button"
        accessibilityLabel={sleep ? `Sleep timer on, ${sleepLabel}` : 'Sleep timer'}
        onPress={() => ui.setSheet('playback')}
        style={{
          height: 40,
          minWidth: 52,
          borderRadius: 999,
          borderWidth: 1,
          borderColor: sleep ? palette.accent : palette.line2,
          paddingHorizontal: 8,
          flexDirection: 'row',
          gap: 4,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Moon size={16} color={sleep ? palette.accent : palette.ink} />
        {sleep ? (
          <Text
            testID="reader-audio-sleep"
            style={{ fontFamily: fonts.mono.medium, fontSize: 12, color: palette.accent }}
          >
            {sleepLabel}
          </Text>
        ) : null}
      </Pressable>
    </View>
  );

  const sheets = (
    <>
      <ContentsSheet
        open={ui.sheet === 'contents'}
        onClose={() => ui.setSheet(null)}
        title={`Chapters · ${chapters.length}`}
        chaptersLabel="Chapters"
        variant="audio"
        playing={playing}
        followCurrent={followChapter}
        initialTab={isTablet ? 'bookmarks' : 'chapters'}
        header={
          <View>
            <Text style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: t.textMuted }}>
              {Math.round(position * 100)}% · {hoursMinutes(leftInBook)} left
              {rate !== 1 ? ` at ${rate}×` : ''}
            </Text>
            <View
              style={{
                marginTop: 8,
                height: 4,
                borderRadius: 2,
                overflow: 'hidden',
                backgroundColor: t.elevated2,
              }}
            >
              <View
                style={{
                  width: `${Math.round(position * 1000) / 10}%`,
                  height: 4,
                  backgroundColor: t.primary,
                }}
              />
            </View>
          </View>
        }
        rows={rows}
        onJump={(i) => {
          seekToGlobal(chapters[i]?.sec ?? 0);
          void TrackPlayer.play();
          ui.setSheet(null);
        }}
        bookmarks={ui.bookmarks}
        onJumpBookmark={(b: ReaderBookmark) => {
          seekToGlobal(b.locator && 'sec' in b.locator ? b.locator.sec : b.position * totalSec);
          ui.setSheet(null);
        }}
        onDeleteBookmark={ui.deleteBookmark}
      />

      <PlaybackSheet
        open={ui.sheet === 'playback'}
        onClose={() => ui.setSheet(null)}
        rate={rate}
        setRate={setRate}
        sleep={sleep}
        setSleep={setSleep}
        skipBack={skipBack}
        setSkipBack={setSkipBack}
        skipForward={skipForward}
        setSkipForward={setSkipForward}
        followChapter={followChapter}
        setFollowChapter={setFollowChapter}
      />
    </>
  );

  // Tablets and unfolded screens (spec: 2026-11-23-tablet-reader-activity-design.md):
  // cover, title and transport on the leading side with the chapter list always
  // visible beside them; below `twoPane` the list sits under the controls. In a
  // tall two-pane column (e.g. 13" iPad portrait, 1032x1376 pt) the cover stacks
  // large above the title and controls so the leading column fills cleanly.
  const coverW = twoPane ? 220 : 200;
  const tabletMetaBlock = (
    <View style={tallTwoPane ? { marginTop: 20 } : { flex: 1, minWidth: 0 }}>
      <Text
        numberOfLines={2}
        style={{ fontFamily: fonts.mono.medium, fontSize: 12.5, color: palette.accent }}
      >
        {`${chapter?.title ?? manifest.title}${chapters.length > 0 ? ` · ${chapterIdx + 1} of ${chapters.length}` : ''}`}
      </Text>
      <Text
        style={{
          marginTop: 6,
          fontFamily: fonts.display.semibold,
          fontSize: 30,
          lineHeight: 36,
          color: palette.ink,
        }}
      >
        {manifest.volumeLabel ? `${manifest.title} · ${manifest.volumeLabel}` : manifest.title}
      </Text>
      {manifest.author ? (
        <Text style={[text.body, { marginTop: 4, fontSize: 15, color: palette.inkSoft }]}>
          {manifest.author}
        </Text>
      ) : null}
      <Pressable
        testID="reader-bookmark-btn"
        accessibilityRole="button"
        accessibilityLabel={bookmarked ? 'Remove bookmark' : 'Add a bookmark here'}
        onPress={toggleBookmark}
        style={({ pressed }) => ({
          alignSelf: 'flex-start',
          marginTop: 16,
          height: 40,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          paddingHorizontal: 16,
          borderRadius: 20,
          borderWidth: 1,
          borderColor: bookmarked ? palette.accent : palette.line2,
          backgroundColor: pressed ? palette.chrome2 : undefined,
        })}
      >
        {bookmarked ? (
          <BookmarkCheck size={16} color={palette.accent} />
        ) : (
          <Bookmark size={16} color={palette.ink} />
        )}
        <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: palette.ink }}>
          Bookmark here
        </Text>
      </Pressable>
    </View>
  );
  const tabletLayout = (
    <View testID="reader-audio" style={{ flex: 1, backgroundColor: palette.page }}>
      <BlurredCover
        coverUrl={manifest.coverUrl}
        contentType={manifest.contentType}
        opacity={0.45}
        height="100%"
      />
      <View
        style={{
          paddingTop: insets.top,
          paddingHorizontal: 12,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
        }}
      >
        <ReaderIconButton
          testID="reader-back"
          Icon={android ? ArrowLeft : ChevronLeft}
          onPress={onBack}
          label="Minimize player"
        />
        <Text style={[text.eyebrow, { flex: 1, fontSize: 10.5, color: palette.inkSoft }]}>
          Playing from your library
        </Text>
        <View style={{ width: 44, alignItems: 'center' }}>
          <SaveDot state={ui.save} onPress={ui.onSaveInfo} />
        </View>
        <ReaderIconButton
          testID="reader-settings-btn"
          Icon={SlidersHorizontal}
          onPress={() => ui.setSheet('playback')}
          label="Playback settings"
        />
      </View>
      <View
        style={{
          flex: 1,
          minHeight: 0,
          flexDirection: twoPane ? 'row' : 'column',
          gap: 32,
          paddingHorizontal: 40,
          paddingBottom: Math.max(insets.bottom, 16) + 8,
        }}
      >
        <View
          testID="reader-audio-lead"
          style={
            twoPane ? { width: '50%', maxWidth: 520, minHeight: 0, paddingBottom: 12 } : undefined
          }
        >
          {tallTwoPane ? (
            <>
              <View
                testID="reader-audio-cover-stage"
                onLayout={onTallCoverArea}
                style={{
                  flex: 1,
                  minHeight: 180,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <View style={{ width: tallCoverBox.w, height: tallCoverBox.h }}>
                  <Cover
                    testID={coverSource ? 'reader-audio-cover' : 'reader-audio-cover-placeholder'}
                    uri={coverSource?.uri ?? null}
                    title={manifest.title}
                    type={type}
                    radius={20}
                  />
                  {playing ? <Equalizer /> : null}
                </View>
              </View>
              {tabletMetaBlock}
              <View style={{ marginTop: 12 }}>{sliderBlock}</View>
              {transportRow}
            </>
          ) : (
            <>
              <View
                style={[
                  { flexDirection: 'row', alignItems: 'center', gap: 24 },
                  twoPane ? { flex: 1, minHeight: 0 } : null,
                ]}
              >
                <View style={{ width: coverW, height: (coverW * 3) / 2 }}>
                  <Cover
                    testID={coverSource ? 'reader-audio-cover' : 'reader-audio-cover-placeholder'}
                    uri={coverSource?.uri ?? null}
                    title={manifest.title}
                    type={type}
                    radius={16}
                  />
                  {playing ? <Equalizer /> : null}
                </View>
                {tabletMetaBlock}
              </View>
              <View style={{ marginTop: 8 }}>{sliderBlock}</View>
              {transportRow}
            </>
          )}
        </View>
        <AudioChapterList
          rows={rows}
          playing={playing}
          followCurrent={followChapter}
          timeLeft={`${hoursMinutes(leftInBook)} left${rate !== 1 ? ` at ${rate}×` : ''}`}
          bookmarkCount={ui.bookmarks.length}
          onJump={(i) => {
            seekToGlobal(chapters[i]?.sec ?? 0);
            void TrackPlayer.play();
          }}
          onBookmarks={() => ui.setSheet('contents')}
        />
      </View>
      {sheets}
      {ui.toast.node}
    </View>
  );

  if (isTablet) {
    return tabletLayout;
  }

  return (
    <View testID="reader-audio" style={{ flex: 1, backgroundColor: palette.page }}>
      <BlurredCover
        coverUrl={manifest.coverUrl}
        contentType={manifest.contentType}
        opacity={0.4}
        height="60%"
      />

      <View
        style={{
          paddingTop: insets.top,
          paddingHorizontal: 8,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 4,
        }}
      >
        <ReaderIconButton
          testID="reader-back"
          Icon={ChevronDown}
          onPress={onBack}
          label="Minimize player"
        />
        <View style={{ flex: 1, minWidth: 0, alignItems: 'center' }}>
          <Text style={[text.eyebrow, { fontSize: 10, color: palette.inkSoft }]}>
            Playing from your library
          </Text>
          <Text
            numberOfLines={1}
            style={{ fontFamily: fonts.sans.semibold, fontSize: 14, color: palette.ink }}
          >
            {manifest.title}
          </Text>
        </View>
        <View style={{ width: 44, alignItems: 'center' }}>
          <SaveDot state={ui.save} onPress={ui.onSaveInfo} />
        </View>
      </View>

      <View style={{ flex: 1, paddingHorizontal: 28, paddingBottom: Math.max(insets.bottom, 8) }}>
        <View
          onLayout={onCoverArea}
          style={{
            flex: 1,
            minHeight: 120,
            marginTop: 16,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <View style={{ width: coverBox.w, height: coverBox.h }}>
            <Cover
              testID={coverSource ? 'reader-audio-cover' : 'reader-audio-cover-placeholder'}
              uri={coverSource?.uri ?? null}
              title={manifest.title}
              type={type}
              radius={16}
            />
            {playing ? <Equalizer /> : null}
          </View>
        </View>

        <View style={{ marginTop: 24, flexDirection: 'row', alignItems: 'flex-end', gap: 12 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Pressable
              testID="reader-audio-chapter-link"
              accessibilityRole="button"
              accessibilityLabel={`Chapter: ${chapter?.title ?? ''}. Show chapters`}
              onPress={() => ui.setSheet('contents')}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
            >
              <Text
                numberOfLines={1}
                style={{
                  flexShrink: 1,
                  fontFamily: fonts.mono.medium,
                  fontSize: 12,
                  color: palette.accent,
                }}
              >
                {chapter?.title ?? manifest.title}
              </Text>
              <ChevronRight size={14} color={palette.accent} />
            </Pressable>
            <Text
              numberOfLines={1}
              style={{
                marginTop: 4,
                fontFamily: fonts.display.semibold,
                fontSize: 24,
                lineHeight: 30,
                color: palette.ink,
              }}
            >
              {manifest.volumeLabel
                ? `${manifest.title} · ${manifest.volumeLabel}`
                : manifest.title}
            </Text>
            {manifest.author ? (
              <Text numberOfLines={1} style={[text.body, { fontSize: 14, color: palette.inkSoft }]}>
                {manifest.author}
              </Text>
            ) : null}
          </View>
          <ReaderIconButton
            testID="reader-bookmark-btn"
            Icon={bookmarked ? BookmarkCheck : Bookmark}
            on={bookmarked}
            onPress={toggleBookmark}
            label={bookmarked ? 'Remove bookmark' : 'Add a bookmark here'}
          />
        </View>

        {sliderBlock}
        {transportRow}
        <View
          style={{
            marginTop: 16,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <Pressable
            testID="reader-toc-btn"
            accessibilityRole="button"
            accessibilityLabel="Chapters"
            onPress={() => ui.setSheet('contents')}
            style={({ pressed }) => ({
              height: 44,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              borderRadius: 999,
              paddingHorizontal: 12,
              backgroundColor: pressed ? palette.chrome2 : undefined,
            })}
          >
            <List size={18} color={palette.ink} />
            <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: palette.ink }}>
              Chapters
            </Text>
          </Pressable>
          <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: palette.inkSoft }}>
            {chapters.length > 0 ? `${chapterIdx + 1} of ${chapters.length}` : ''}
          </Text>
          <Pressable
            testID="reader-settings-btn"
            accessibilityRole="button"
            accessibilityLabel="Playback"
            onPress={() => ui.setSheet('playback')}
            style={({ pressed }) => ({
              height: 44,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              borderRadius: 999,
              paddingHorizontal: 12,
              backgroundColor: pressed ? palette.chrome2 : undefined,
            })}
          >
            <SlidersHorizontal size={18} color={palette.ink} />
            <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: palette.ink }}>
              Playback
            </Text>
          </Pressable>
        </View>
      </View>

      {sheets}

      {ui.toast.node}
    </View>
  );
}
