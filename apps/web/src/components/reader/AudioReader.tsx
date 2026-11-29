'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, Moon, Pause, Play, RotateCcw, RotateCw } from 'lucide-react';
import type { AudioTrack, ReaderBookmark, ReaderManifest } from '@bookkeeprr/types';
import { isContentType } from '@bookkeeprr/types';
import { Cover as CoverArt } from '@/components/Cover';
import { cn } from '@/lib/utils';
import { ReaderRoot } from './ReaderRoot';
import { ReaderShell } from './ReaderShell';
import { TocList } from './SidePanel';
import { PLAYBACK_SPEEDS, PlaybackPanel, SLEEP_END_OF_CHAPTER } from './SettingsSheet';
import { loadReaderSettings, saveReaderSettings } from './lib/reader-settings-storage';
import { chapterIndexAt, chapterPositions } from './lib/format';
import { audioPosition, audioSec } from './lib/position';
import { clockLabel, matchesNear } from './lib/bookmarks';
import {
  globalToTrack,
  totalDuration,
  trackToGlobal,
  type TimelineTrack,
} from './lib/audio-timeline';
import { useProgress } from './hooks/useProgress';
import { useReadingHeartbeat } from './hooks/useReadingHeartbeat';

export interface AudioReaderProps {
  manifest: ReaderManifest;
  compact?: boolean;
  /** Leave the reader. */
  onBack?: () => void;
  /** The last track played to the end. */
  onFinished?: () => void;
  /** Handoff card slot. */
  handoff?: ReactNode;
}

const COMMIT_INTERVAL_SEC = 4;

/** The audio URL for one track's backing file. */
function audioUrl(fileId: number): string {
  return `/api/reader/audio/${fileId}`;
}

/**
 * The audiobook player. A volume's `manifest.tracks` form one continuous
 * timeline; a single `<audio>` element plays the current track and its
 * `currentTime` maps to a global second via the timeline helpers. Progress is
 * committed as a 0..1 position with an `{ sec }` locator (every ~4 s and on
 * pause). Wrapped in a `ReaderRoot` seeded to the `dark` theme.
 */
export function AudioReader({
  manifest,
  compact = false,
  onBack,
  onFinished,
  handoff,
}: AudioReaderProps) {
  return (
    <ReaderRoot
      initialTheme="dark"
      initialAuto={false}
      persistKind="audio"
      dataTestId="reader-audio"
      style={{ position: 'absolute', inset: 0, overflow: 'hidden' }}
    >
      <AudioPlayer
        manifest={manifest}
        compact={compact}
        onBack={onBack}
        onFinished={onFinished}
        handoff={handoff}
      />
    </ReaderRoot>
  );
}

function AudioPlayer({
  manifest,
  onBack,
  onFinished,
  handoff,
}: {
  manifest: ReaderManifest;
  compact: boolean;
  onBack?: () => void;
  onFinished?: () => void;
  handoff?: ReactNode;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  // At most one pending one-shot `loadedmetadata` handler: seekTo and onEnded
  // both register one after switching tracks; only the latest intent may win.
  const loadedHandlerRef = useRef<(() => void) | null>(null);

  const setLoadedHandler = useCallback((handler: () => void) => {
    const audio = audioRef.current;
    if (!audio) return;
    if (loadedHandlerRef.current) {
      audio.removeEventListener('loadedmetadata', loadedHandlerRef.current);
    }
    const wrapped = () => {
      audio.removeEventListener('loadedmetadata', wrapped);
      if (loadedHandlerRef.current === wrapped) loadedHandlerRef.current = null;
      handler();
    };
    loadedHandlerRef.current = wrapped;
    audio.addEventListener('loadedmetadata', wrapped);
  }, []);

  useEffect(
    () => () => {
      const audio = audioRef.current;
      if (audio && loadedHandlerRef.current) {
        audio.removeEventListener('loadedmetadata', loadedHandlerRef.current);
      }
      loadedHandlerRef.current = null;
    },
    [],
  );

  const tracks: AudioTrack[] = useMemo(() => manifest.tracks ?? [], [manifest.tracks]);
  const timeline: TimelineTrack[] = tracks;
  const totalSec = useMemo(
    () => manifest.totalSec ?? (totalDuration(timeline) || 0),
    [manifest.totalSec, timeline],
  );

  const { position, commit, restartedFromFinish, saveState } = useProgress(manifest);

  const seedLoc = manifest.progress.locator;
  const seedSec = seedLoc && 'sec' in seedLoc ? seedLoc.sec : audioSec(position, totalSec);

  const [globalSec, setGlobalSec] = useState(Math.max(0, seedSec));
  const globalRef = useRef(globalSec);
  globalRef.current = globalSec;

  const [trackIdx, setTrackIdx] = useState(() => globalToTrack(timeline, seedSec).trackIdx);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeedState] = useState(1);
  const [sleep, setSleep] = useState(0);
  const [sleepLeft, setSleepLeft] = useState(0);
  const [autoscroll, setAutoscrollState] = useState(true);

  // Hydrate persisted rate + auto-scroll once, after mount (SSR markup safety).
  // The sleep timer is transient and never persisted.
  useEffect(() => {
    const stored = loadReaderSettings('audio');
    if (stored.rate !== undefined) setSpeedState(stored.rate);
    if (stored.autoscroll !== undefined) setAutoscrollState(stored.autoscroll);
  }, []);

  const setSpeed = useCallback((value: number) => {
    setSpeedState(value);
    saveReaderSettings('audio', { rate: value });
  }, []);

  const setAutoscroll = useCallback((value: boolean) => {
    setAutoscrollState(value);
    saveReaderSettings('audio', { autoscroll: value });
  }, []);

  const lastCommitRef = useRef(0);

  // Reading-stats heartbeat: active while playing; units = whole minutes.
  const lastUnitSecRef = useRef(globalRef.current);
  const getAudioUnitDelta = useCallback((): number => {
    const advanced = globalRef.current - lastUnitSecRef.current;
    if (advanced <= 0) {
      lastUnitSecRef.current = globalRef.current;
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

  const pos = totalSec > 0 ? audioPosition(globalSec, totalSec) : 0;
  const chapters = useMemo(() => manifest.chapters ?? [], [manifest.chapters]);
  const starts = useMemo(() => chapterPositions(manifest), [manifest]);
  const curChapterIdx = chapterIndexAt(manifest, pos);

  const commitSec = useCallback(
    (sec: number) => {
      const clamped = Math.max(0, Math.min(totalSec || sec, sec));
      commit(audioPosition(clamped, totalSec), { sec: clamped });
    },
    [commit, totalSec],
  );

  // Initial resume seek: a fresh <audio> starts at 0; seek to the saved offset
  // once metadata is known (reads globalRef so an early scrub wins).
  const initialSeekDoneRef = useRef(false);
  useEffect(() => {
    if (initialSeekDoneRef.current) return;
    initialSeekDoneRef.current = true;
    const audio = audioRef.current;
    if (!audio) return;
    const apply = () => {
      const { offsetSec } = globalToTrack(timeline, globalRef.current);
      if (offsetSec > 0) audio.currentTime = offsetSec;
    };
    if (audio.readyState >= HTMLMediaElement.HAVE_METADATA) apply();
    else setLoadedHandler(apply);
  }, [timeline, setLoadedHandler]);

  /** Move the global playhead to `sec`, switching tracks when needed. */
  const seekTo = useCallback(
    (sec: number, andPlay?: boolean) => {
      const clamped = Math.max(0, Math.min(totalSec > 0 ? totalSec : sec, sec));
      const { trackIdx: nextTrack, offsetSec } = globalToTrack(timeline, clamped);
      setGlobalSec(clamped);
      globalRef.current = clamped;
      const audio = audioRef.current;
      if (nextTrack !== trackIdx) {
        setTrackIdx(nextTrack);
        if (audio) {
          const resume = andPlay ?? !audio.paused;
          setLoadedHandler(() => {
            audio.currentTime = offsetSec;
            if (resume) void audio.play();
          });
        }
      } else if (audio) {
        audio.currentTime = offsetSec;
        if (andPlay) void audio.play();
      }
      commitSec(clamped);
    },
    [timeline, trackIdx, totalSec, commitSec, setLoadedHandler],
  );

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) {
      setPlaying(true);
      void audio.play();
    } else {
      setPlaying(false);
      audio.pause();
    }
  }, []);

  const skip = useCallback((deltaSec: number) => seekTo(globalRef.current + deltaSec), [seekTo]);

  const cycleSpeed = useCallback(() => {
    const i = PLAYBACK_SPEEDS.indexOf(speed as (typeof PLAYBACK_SPEEDS)[number]);
    setSpeed(PLAYBACK_SPEEDS[(i + 1) % PLAYBACK_SPEEDS.length] ?? 1);
  }, [speed, setSpeed]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = speed;
  }, [speed, trackIdx]);

  const onTimeUpdate = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const g = trackToGlobal(timeline, trackIdx, audio.currentTime);
    setGlobalSec(g);
    globalRef.current = g;
    const now = Date.now() / 1000;
    if (now - lastCommitRef.current >= COMMIT_INTERVAL_SEC) {
      lastCommitRef.current = now;
      commitSec(g);
    }
  }, [timeline, trackIdx, commitSec]);

  const onPlay = useCallback(() => setPlaying(true), []);
  const onPause = useCallback(() => {
    setPlaying(false);
    commitSec(globalRef.current);
  }, [commitSec]);

  const onEnded = useCallback(() => {
    if (trackIdx < timeline.length - 1) {
      const next = trackIdx + 1;
      setTrackIdx(next);
      const audio = audioRef.current;
      if (audio) {
        setLoadedHandler(() => {
          audio.currentTime = 0;
          void audio.play();
        });
      }
    } else {
      // The last track ran out: the book is finished.
      setPlaying(false);
      commit(1, { sec: totalSec });
      onFinished?.();
    }
  }, [trackIdx, timeline.length, totalSec, commit, setLoadedHandler, onFinished]);

  // Space toggles playback (unless typing or pressing a focused button).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ' ') return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('input, textarea, button, [role="slider"]')) return;
      e.preventDefault();
      togglePlay();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [togglePlay]);

  // --- sleep timer: minutes countdown while playing, or end of chapter ---
  useEffect(() => {
    setSleepLeft(sleep > 0 ? sleep * 60 : 0);
  }, [sleep]);
  useEffect(() => {
    if (!playing || sleep <= 0) return;
    const id = setInterval(() => {
      setSleepLeft((s) => {
        if (s <= 1) {
          audioRef.current?.pause();
          setSleep(0);
          return 0;
        }
        return s - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [playing, sleep]);
  const sleepChapterRef = useRef(curChapterIdx);
  useEffect(() => {
    if (sleep === SLEEP_END_OF_CHAPTER) {
      if (playing && curChapterIdx !== sleepChapterRef.current) {
        audioRef.current?.pause();
        setSleep(0);
      }
    }
    sleepChapterRef.current = curChapterIdx;
  }, [sleep, curChapterIdx, playing]);

  // --- chapter list auto-scroll ---
  const listRef = useRef<HTMLOListElement | null>(null);
  useEffect(() => {
    if (!autoscroll) return;
    listRef.current
      ?.querySelector<HTMLElement>('[aria-current="true"]')
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [curChapterIdx, autoscroll]);

  // Chapter bounds in seconds (chapters when present, else tracks).
  const rows = useMemo(() => {
    if (chapters.length > 0) {
      return chapters.map((c, i) => {
        const start = (starts[i] ?? 0) * totalSec;
        const end = chapters[i + 1] != null ? (starts[i + 1] ?? 1) * totalSec : totalSec;
        return { title: c.title, start, end };
      });
    }
    return tracks.map((t, i) => {
      const start = trackToGlobal(timeline, i, 0);
      return { title: t.title ?? `Track ${i + 1}`, start, end: start + (t.durationSec ?? 0) };
    });
  }, [chapters, starts, totalSec, tracks, timeline]);

  const curRow =
    chapters.length > 0
      ? Math.max(0, curChapterIdx)
      : Math.max(
          0,
          rows.findIndex((r) => globalSec >= r.start && globalSec < r.end),
        );
  const cur = rows[curRow] ?? { title: manifest.title, start: 0, end: totalSec };
  const inChapter = Math.max(0, globalSec - cur.start);
  const chapterLen = Math.max(1, cur.end - cur.start);
  const leftAtSpeed = Math.max(0, totalSec - globalSec) / speed;
  const bookPct = Math.round(pos * 100);
  const contentType = isContentType(manifest.contentType) ? manifest.contentType : 'audiobook';
  const currentTrack = tracks[trackIdx] ?? tracks[0];
  const currentFileId = currentTrack?.fileId ?? -1;

  const onGoBookmark = (b: ReaderBookmark) =>
    seekTo(
      b.locator && 'sec' in b.locator ? b.locator.sec : audioSec(b.position, totalSec),
      playing,
    );

  const sleepText =
    sleep === 0
      ? 'Sleep'
      : sleep === SLEEP_END_OF_CHAPTER
        ? 'End of ch.'
        : `${clockLabel(sleepLeft)} left`;

  return (
    <ReaderShell
      manifest={manifest}
      kind="audio"
      onBack={onBack}
      position={pos}
      save={saveState}
      sub={manifest.author ? `${cur.title} · ${manifest.author}` : cur.title}
      restartedFromFinish={restartedFromFinish}
      handoff={handoff}
      bookmark={{
        draft: {
          position: pos,
          locator: { sec: Math.round(globalSec) },
          label: `${cur.title} · ${clockLabel(inChapter)}`,
          excerpt: null,
        },
        // Within five seconds counts as "this moment".
        matches: matchesNear(pos, totalSec > 0 ? 5 / totalSec : 0),
      }}
      onGoBookmark={onGoBookmark}
      contents={{
        label: 'Chapters',
        count: rows.length,
        render: (close) => (
          <TocList
            rows={rows.map((r) => ({ label: r.title, meta: clockLabel(r.end - r.start) }))}
            current={curRow}
            onPick={(i) => {
              seekTo(Math.min(totalSec, (rows[i]?.start ?? 0) + 0.5), playing);
              close();
            }}
          />
        ),
      }}
      display={(close, chrome) => (
        <PlaybackPanel
          speed={speed}
          setSpeed={setSpeed}
          sleep={sleep}
          setSleep={setSleep}
          autoScroll={autoscroll}
          setAutoScroll={setAutoscroll}
          chromeMode={chrome.mode}
          setChromeMode={chrome.setMode}
          onClose={close}
        />
      )}
    >
      {(api) => (
        <div className="grid h-full overflow-y-auto bg-[var(--reader-page)] lg:grid-cols-[minmax(0,1fr)_minmax(380px,520px)] lg:overflow-hidden">
          <audio
            ref={audioRef}
            src={currentFileId >= 0 ? audioUrl(currentFileId) : undefined}
            preload="metadata"
            onTimeUpdate={onTimeUpdate}
            onPlay={onPlay}
            onPause={onPause}
            onEnded={onEnded}
            className="hidden"
          />
          <section className="flex flex-col items-center justify-center gap-7 px-6 py-8">
            <div className="relative w-[min(300px,60vw)]">
              <div className="relative aspect-[2/3] w-full overflow-hidden rounded-2xl shadow-2xl">
                <CoverArt
                  className="absolute inset-0"
                  src={manifest.coverUrl}
                  contentType={contentType}
                  title={manifest.title}
                  alt=""
                  hideType
                />
              </div>
              {playing && (
                <span
                  aria-hidden
                  className="absolute bottom-3 right-3 flex h-6 items-end gap-[3px] rounded-lg bg-[var(--reader-chrome)] px-2 py-1"
                >
                  {[0, 1, 2, 3].map((i) => (
                    <span
                      key={i}
                      className="block w-[3px] rounded-full bg-[var(--reader-accent)]"
                      style={{
                        height: '100%',
                        animation: `rd-eq .9s ease-in-out ${i * 0.14}s infinite`,
                      }}
                    />
                  ))}
                </span>
              )}
            </div>
            <div className="text-center">
              <div className="font-mono text-[11.5px] uppercase tracking-[0.14em] text-[var(--reader-accent)]">
                {cur.title}
              </div>
              <h1 className="mt-1.5 font-display text-[28px] font-semibold text-[var(--reader-ink)]">
                {manifest.title}
              </h1>
              {manifest.author && (
                <div className="mt-0.5 text-[14px] text-[var(--reader-ink-soft)]">
                  {manifest.author}
                </div>
              )}
            </div>
            <div className="flex w-full max-w-[520px] flex-col gap-4">
              {/* Whole book: drag anywhere to seek across tracks. */}
              <div>
                <div className="mb-1 font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--reader-ink-soft)]">
                  Book
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.max(1, Math.round(totalSec))}
                  value={Math.round(Math.min(globalSec, totalSec))}
                  onChange={(e) => seekTo(Number(e.target.value), playing)}
                  aria-label="Position in book"
                  className="h-1.5 w-full cursor-pointer accent-[var(--reader-accent)]"
                />
                <div className="mt-1.5 flex justify-between font-mono text-[12px] tabular-nums text-[var(--reader-ink-soft)]">
                  <span data-testid="audio-book-elapsed">{clockLabel(globalSec)}</span>
                  <span data-testid="audio-book-remaining">
                    -{clockLabel(Math.max(0, totalSec - globalSec))}
                  </span>
                </div>
              </div>
              <div>
                <div className="mb-1 truncate font-mono text-[10px] uppercase tracking-[0.14em] text-[var(--reader-ink-soft)]">
                  {chapters.length > 0 ? 'Chapter' : 'Track'}
                </div>
                <input
                  type="range"
                  min={0}
                  max={Math.round(chapterLen)}
                  value={Math.round(Math.min(inChapter, chapterLen))}
                  onChange={(e) => seekTo(cur.start + Number(e.target.value), playing)}
                  aria-label="Position in chapter"
                  className="h-1.5 w-full cursor-pointer accent-[var(--reader-accent)]"
                />
                <div className="mt-1.5 flex justify-between font-mono text-[12px] tabular-nums text-[var(--reader-ink-soft)]">
                  <span>{clockLabel(inChapter)}</span>
                  <span>-{clockLabel(chapterLen - inChapter)}</span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3 sm:gap-4">
              <button
                type="button"
                onClick={cycleSpeed}
                aria-label="Playback speed"
                className="h-10 min-w-14 rounded-full border border-[var(--reader-line-2)] px-3 font-mono text-[13px] font-semibold text-[var(--reader-ink)] hover:bg-[var(--reader-chrome)]"
              >
                {speed}×
              </button>
              <button
                type="button"
                onClick={() => skip(-15)}
                aria-label="Back 15 seconds"
                className="relative grid size-12 place-items-center rounded-full text-[var(--reader-ink)] hover:bg-[var(--reader-chrome)]"
              >
                <RotateCcw className="size-6" aria-hidden />
                <span className="absolute font-mono text-[9px] font-bold">15</span>
              </button>
              <button
                type="button"
                onClick={togglePlay}
                aria-label={playing ? 'Pause' : 'Play'}
                className="grid size-[72px] place-items-center rounded-full bg-[var(--reader-accent)] text-primary-foreground shadow-xl hover:brightness-110"
              >
                {playing ? (
                  <Pause className="size-8" fill="currentColor" aria-hidden />
                ) : (
                  <Play className="ml-1 size-8" fill="currentColor" aria-hidden />
                )}
              </button>
              <button
                type="button"
                onClick={() => skip(30)}
                aria-label="Forward 30 seconds"
                className="relative grid size-12 place-items-center rounded-full text-[var(--reader-ink)] hover:bg-[var(--reader-chrome)]"
              >
                <RotateCw className="size-6" aria-hidden />
                <span className="absolute font-mono text-[9px] font-bold">30</span>
              </button>
              <SleepButton active={sleep !== 0} text={sleepText} onClick={api.openDisplay} />
            </div>
          </section>
          <section className="flex min-h-0 flex-col border-t border-[var(--reader-line)] bg-[var(--reader-chrome)] lg:border-l lg:border-t-0">
            <div className="shrink-0 border-b border-[var(--reader-line)] px-5 py-4">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="font-mono text-[11px] uppercase tracking-[0.14em] text-[var(--reader-ink-soft)]">
                  {chapters.length > 0 ? 'Chapters' : 'Tracks'} · {rows.length}
                </h2>
                <span className="font-mono text-[12px] text-[var(--reader-ink-soft)]">
                  {bookPct}% · {clockLabel(leftAtSpeed)} left{speed !== 1 ? ` at ${speed}×` : ''}
                </span>
              </div>
              <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-[var(--reader-line-2)]">
                <div
                  className="h-full bg-[var(--reader-accent)]"
                  style={{ width: `${bookPct}%` }}
                />
              </div>
            </div>
            <ol ref={listRef} className="rd-scroll min-h-0 flex-1 overflow-y-auto p-2">
              {rows.map((r, i) => {
                const isCur = i === curRow;
                const done = !isCur && globalSec >= r.end;
                return (
                  <li key={`${r.title}:${i}`}>
                    <button
                      type="button"
                      aria-current={isCur ? 'true' : undefined}
                      onClick={() => seekTo(Math.min(totalSec, r.start + 0.5), playing)}
                      className={cn(
                        'flex h-12 w-full items-center gap-3 rounded-xl px-3 text-left transition',
                        isCur
                          ? 'bg-[var(--reader-page)] ring-1 ring-[var(--reader-line-2)]'
                          : 'hover:bg-[var(--reader-chrome-2)]',
                      )}
                    >
                      <span
                        className={cn(
                          'grid size-7 shrink-0 place-items-center rounded-full font-mono text-[11px] font-semibold',
                          isCur
                            ? 'bg-[var(--reader-accent)] text-primary-foreground'
                            : done
                              ? 'text-[var(--reader-accent)]'
                              : 'border border-[var(--reader-line-2)] text-[var(--reader-ink-soft)]',
                        )}
                      >
                        {isCur ? (
                          playing ? (
                            <Pause className="size-3" fill="currentColor" aria-hidden />
                          ) : (
                            <Play className="ml-0.5 size-3" fill="currentColor" aria-hidden />
                          )
                        ) : done ? (
                          <Check className="size-3.5" aria-hidden />
                        ) : (
                          i + 1
                        )}
                      </span>
                      <span
                        className={cn(
                          'flex-1 truncate text-[14.5px]',
                          isCur
                            ? 'font-semibold text-[var(--reader-ink)]'
                            : done
                              ? 'text-[var(--reader-ink-soft)]'
                              : 'text-[var(--reader-ink)]',
                        )}
                      >
                        {r.title}
                      </span>
                      <span className="font-mono text-[12px] tabular-nums text-[var(--reader-ink-soft)]">
                        {isCur
                          ? `${clockLabel(r.end - globalSec)} left`
                          : clockLabel(r.end - r.start)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        </div>
      )}
    </ReaderShell>
  );
}

function SleepButton({
  active,
  text,
  onClick,
}: {
  active: boolean;
  text: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Sleep timer"
      aria-pressed={active}
      className={cn(
        'flex h-10 items-center gap-1.5 rounded-full border px-3 font-mono text-[12.5px] font-semibold hover:bg-[var(--reader-chrome)]',
        active
          ? 'border-[var(--reader-accent)] text-[var(--reader-accent)]'
          : 'border-[var(--reader-line-2)] text-[var(--reader-ink)]',
      )}
    >
      <Moon className="size-4" aria-hidden />
      {text}
    </button>
  );
}
