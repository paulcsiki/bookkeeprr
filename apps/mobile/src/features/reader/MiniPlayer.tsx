import { useEffect, useMemo, useRef } from 'react';
import { Pressable, Text, View } from 'react-native';
import TrackPlayer, {
  State,
  useActiveTrack,
  usePlaybackState,
  useProgress,
} from 'react-native-track-player';
import { Pause, Play, RotateCcw } from 'lucide-react-native';
import { Cover, useKitPlatform } from '@/components/kit';
import { useLayout } from '@/responsive/useLayout';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { setNowPlaying, useNowPlaying, type NowPlaying } from '@/state/nowPlayingStore';
import { useReadingProgress } from '@/api/hooks/useReadingProgress';
import { useCoverSource } from './BlurredCover';
import { chapterBounds, chapterIndexAt, mmss } from './lib/audio-chapters';
import { audioPosition } from './lib/position';
import { trackToGlobal } from './lib/audio-timeline';

/** Height the iOS mini player adds above the floating tab bar (64 + border + margin). */
export const MINI_PLAYER_IOS_HEIGHT = 74;

/** How often the mini player saves the listening position (ms). */
const COMMIT_EVERY_MS = 10_000;

/** The global second the native player is at, from the active track's offset. */
function useGlobalSec(np: NowPlaying): { sec: number; playing: boolean } {
  const active = useActiveTrack();
  const { position } = useProgress(1000);
  const state = usePlaybackState();
  const idx = useMemo(() => {
    const i = active?.id ? np.trackIds.indexOf(String(active.id)) : -1;
    return i >= 0 ? i : 0;
  }, [active, np.trackIds]);
  const timeline = np.timeline.map((d) => ({ durationSec: d }));
  return {
    sec: trackToGlobal(timeline, idx, position),
    playing: state.state === State.Playing,
  };
}

/**
 * The collapsed audiobook player (mock `MiniPlayer`) that sits above the tab
 * bar while a book is loaded and the full player is closed: cover, title,
 * chapter and time left in it, skip back, play / pause. Tap opens the full
 * player; long-press stops playback and dismisses it. iOS: a glass pill.
 * Android: an M3 surface card with a progress line. Saving the listening
 * position while the full player is closed is NOT done here: it lives in
 * `AudioPositionSaver`, mounted by the app shell whatever chrome shows.
 */
export function MiniPlayer({
  onOpen,
  docked = false,
}: {
  onOpen: (np: NowPlaying) => void;
  /**
   * Content of the native iOS bottom accessory (UITabAccessory): the system
   * draws the glass container and sizes it, so no chrome, margins or shadow
   * of our own, and a compact row that fits its height.
   */
  docked?: boolean;
}) {
  const current = useNowPlaying((s) => s.current);
  const playerOpen = useNowPlaying((s) => s.playerOpen);
  if (!current || playerOpen) return null;
  return <MiniPlayerBar np={current} onOpen={onOpen} docked={docked} />;
}

/**
 * Headless: commits the listening position every few seconds while audio plays
 * and the full player is closed (the full player saves its own while open).
 * The shell mounts exactly one, independent of any mini player chrome (native
 * accessory, overlay or drawn bar), so progress is saved on every iOS version.
 */
export function AudioPositionSaver() {
  const current = useNowPlaying((s) => s.current);
  const playerOpen = useNowPlaying((s) => s.playerOpen);
  if (!current || playerOpen) return null;
  return <PositionCommitter np={current} />;
}

function PositionCommitter({ np }: { np: NowPlaying }) {
  const { sec, playing } = useGlobalSec(np);
  const { commit } = useReadingProgress(np.readableKey, {
    seriesId: np.seriesId,
    volumeId: np.volumeId,
    contentType: np.contentType,
  });
  const lastCommit = useRef(0);
  useEffect(() => {
    if (!playing || sec <= 0) return;
    const now = Date.now();
    if (now - lastCommit.current < COMMIT_EVERY_MS) return;
    lastCommit.current = now;
    commit(audioPosition(sec, np.totalSec), { sec });
  }, [playing, sec, np.totalSec, commit]);
  return null;
}

function MiniPlayerBar({
  np,
  onOpen,
  docked,
}: {
  np: NowPlaying;
  onOpen: (np: NowPlaying) => void;
  docked: boolean;
}) {
  const t = useTokens();
  const ios = useKitPlatform() === 'ios';
  const { isTablet } = useLayout();
  const { sec, playing } = useGlobalSec(np);
  const cover = useCoverSource(np.coverUrl);

  const chIdx = chapterIndexAt(np.chapters, sec);
  const { start, len } = chapterBounds(np.chapters, chIdx, np.totalSec);
  const pos = Math.max(0, Math.min(len, sec - start));
  const chapterTitle = np.chapters[chIdx]?.title ?? '';

  const skipBack = () => void TrackPlayer.seekBy(-np.skipBack);
  const toggle = () => void (playing ? TrackPlayer.pause() : TrackPlayer.play());
  const dismiss = () => {
    void TrackPlayer.reset();
    setNowPlaying(null);
  };

  const btn = docked ? 40 : 44;
  return (
    <View
      testID="mini-player"
      style={
        docked
          ? { flex: 1, justifyContent: 'center' }
          : {
              // Tablets float it in the shell:
              // iPad a centred capsule (max 560), Android a docked full-width bar with
              // rounded top corners.
              ...(isTablet
                ? ios
                  ? { width: '100%', maxWidth: 560, marginHorizontal: 0, marginBottom: 0 }
                  : { width: '100%', marginHorizontal: 0, marginBottom: 0 }
                : { marginHorizontal: 16, marginBottom: 8 }),
              overflow: 'hidden',
              ...(isTablet && !ios
                ? { borderTopLeftRadius: 16, borderTopRightRadius: 16, borderRadius: 0 }
                : { borderRadius: ios ? 999 : 16 }),
              borderWidth: 1,
              borderColor: ios ? t.glassBorder : t.border,
              backgroundColor: ios ? t.glass : t.elevated2,
              shadowColor: t.scrim,
              shadowOpacity: 0.4,
              shadowRadius: 16,
              shadowOffset: { width: 0, height: 8 },
              elevation: 6,
            }
      }
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          padding: docked ? 4 : 8,
          paddingLeft: docked ? 12 : 8,
          paddingRight: 4,
        }}
      >
        <Pressable
          testID="mini-player-open"
          accessibilityRole="button"
          accessibilityLabel={`Open player, ${np.title}`}
          accessibilityHint="Long press to stop and close"
          onPress={() => onOpen(np)}
          onLongPress={dismiss}
          style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12 }}
        >
          <View
            style={
              docked
                ? { width: 28, height: 42 }
                : { width: 32, height: 48, marginLeft: ios ? 6 : 0 }
            }
          >
            <Cover uri={cover?.uri ?? null} title={np.title} type="audio" size="sm" radius={6} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text
              numberOfLines={1}
              style={{ fontFamily: fonts.sans.semibold, fontSize: 14, color: t.text }}
            >
              {np.title}
            </Text>
            <Text
              numberOfLines={1}
              style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted }}
            >
              {chapterTitle ? `${chapterTitle} · ` : ''}-{mmss(len - pos)}
            </Text>
          </View>
        </Pressable>
        <Pressable
          testID="mini-player-back"
          accessibilityRole="button"
          accessibilityLabel={`Back ${np.skipBack} seconds`}
          onPress={skipBack}
          style={{
            width: btn,
            height: btn,
            borderRadius: btn / 2,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <RotateCcw size={20} color={t.text} />
        </Pressable>
        <Pressable
          testID="mini-player-playpause"
          accessibilityRole="button"
          accessibilityLabel={playing ? 'Pause' : 'Play'}
          onPress={toggle}
          style={{
            width: btn,
            height: btn,
            borderRadius: btn / 2,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: t.primary,
          }}
        >
          {playing ? (
            <Pause size={20} color={t.primaryFg} fill={t.primaryFg} />
          ) : (
            <Play size={20} color={t.primaryFg} fill={t.primaryFg} style={{ marginLeft: 2 }} />
          )}
        </Pressable>
      </View>
      {!ios ? (
        <View style={{ height: 3, backgroundColor: t.elevated }}>
          <View
            testID="mini-player-progress"
            style={{
              height: 3,
              width: `${len > 0 ? (pos / len) * 100 : 0}%`,
              backgroundColor: t.primary,
            }}
          />
        </View>
      ) : null}
    </View>
  );
}
