import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { AlertTriangle, Download, Search } from 'lucide-react-native';
import { AdaptiveSheet, Toggle, toast } from '@/components/kit';
import { useLayout } from '@/responsive/useLayout';
import { formatBytes } from '@bookkeeprr/logic';
import { ApiError } from '@/api/client';
import type { ContentType } from '@/api/schemas';
import {
  DuplicateGrabError,
  grabConflictDownloadId,
  useGrabSeriesRelease,
  useSearchIndexers,
  useSeriesReleases,
} from '@/api/hooks/useSeriesDetail';
import { useOnlineGate } from '@/features/system/online';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { ago, mergeReleases, reasonLabel, type ReleaseItem } from './model';
import { SolidBadge } from './parts';

function grabError(err: unknown): string {
  if (err instanceof ApiError) {
    const code = (err.body as { code?: unknown } | null)?.code;
    if (code === 'already-grabbed') {
      return 'That torrent is already downloading under another release.';
    }
    if (err.status === 409) return 'That release is already downloading or on disk.';
    if (err.status === 503) return 'The download client isn’t configured.';
    if (err.status === 502) return 'The download client didn’t accept it.';
  }
  return 'Couldn’t grab that release.';
}

type ToastAction = { label: string; onPress: () => void };

/**
 * The toast for a 409 `duplicate-grab`: the torrent already has a finished
 * download row. A plain grab offers "Grab anyway" (the server revives the
 * release's own failed or retired row); when that was already a forced grab,
 * the row belongs to another release, so the way out is the download itself.
 */
export function duplicateToast(
  err: DuplicateGrabError,
  grabAnyway: () => void,
  viewDownload: ToastAction | undefined,
): Parameters<typeof toast>[0] {
  const view = err.downloadId !== null ? viewDownload : undefined;
  if (err.forced) {
    return {
      message: 'Another download already has this torrent',
      sub: 'Retry or clear that download in Activity.',
      tone: 'err',
      durationMs: 6000,
      ...(view ? { action: view } : {}),
    };
  }
  const anyway: ToastAction = { label: 'Grab anyway', onPress: grabAnyway };
  const status = err.download?.status;
  if (status === 'failed') {
    return {
      message: 'This torrent already failed here',
      sub: 'Grab anyway adds it to the download client again.',
      tone: 'err',
      durationMs: 6000,
      action: anyway,
    };
  }
  if (status === 'superseded') {
    return {
      message: 'This torrent was already downloaded here and replaced',
      sub: 'Pick a different release, or grab this one anyway.',
      tone: 'err',
      durationMs: 6000,
      action: anyway,
    };
  }
  // The row couldn't be read: say what the server said, not a guess.
  const said = err.message ? `${err.message[0]!.toUpperCase()}${err.message.slice(1)}. ` : '';
  return {
    message: 'This torrent is already tracked here',
    sub: `${said}Grab anyway adds it again, or clear it in Activity.`,
    tone: 'err',
    durationMs: 6000,
    action: anyway,
  };
}

/** Headline for a failed live search: only a 502 means no indexer answered. */
export function liveSearchError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 502) return 'No indexer answered';
    if (err.status === 403) return 'Only admins can search indexers';
    if (err.status === 404) return 'This series no longer exists';
  }
  return 'The search failed';
}

/**
 * Search releases sheet (mock `ReleasesSheet`). Opens on the releases already
 * stored for the series (automatic searches + earlier searches) and never
 * calls the indexers on open; "Search indexers now" is the explicit live call.
 * Non-matching releases show their reason and a Force grab with a confirm step.
 */
export function ReleasesSheet({
  open,
  onClose,
  seriesId,
  contentType,
  title,
  focus,
  query,
  onViewDownloads,
}: {
  open: boolean;
  onClose: () => void;
  seriesId: number;
  contentType: ContentType;
  title: string;
  /** What we're looking for, e.g. "Vol. 3" or "every missing volume". */
  focus: string;
  /** Initial live-search query. */
  query: string;
  /** "View download" on a grab conflict: Activity filtered to this series. */
  onViewDownloads?: () => void;
}) {
  const t = useTokens();
  // The tablet sheet pads its own body; the phone sheet's children pad themselves.
  const pad = useLayout().isTablet ? 0 : 20;
  const stored = useSeriesReleases(seriesId, open);
  const live = useSearchIndexers(seriesId);
  const grab = useGrabSeriesRelease(seriesId);
  const [q, setQ] = useState(query);
  const [only, setOnly] = useState(true);
  const [state, setState] = useState<Record<string, 'grabbing' | 'grabbed' | 'confirm'>>({});
  const { gate } = useOnlineGate();

  const all = mergeReleases(contentType, stored.data ?? [], live.data ?? null);
  const list = only ? all.filter((r) => r.reason === null && !r.stale) : all;
  const hidden = all.length - list.length;

  // "View download": close the sheet and open Activity for this series.
  const viewDownload =
    onViewDownloads !== undefined
      ? {
          label: 'View download',
          onPress: () => {
            onClose();
            onViewDownloads();
          },
        }
      : undefined;

  // `force` is "Grab anyway": sent after the confirm on a flagged release, or
  // from the action on a duplicate-grab toast.
  const doGrab = gate((r: ReleaseItem, force: boolean = false) => {
    setState((s) => ({ ...s, [r.key]: 'grabbing' }));
    grab.mutate(
      { source: r.source, force },
      {
        onSuccess: () => {
          setState((s) => ({ ...s, [r.key]: 'grabbed' }));
          toast({ message: `${r.target ?? title} is downloading`, sub: 'Track it in Activity.' });
        },
        onError: (err) => {
          setState((s) => {
            const c = { ...s };
            delete c[r.key];
            return c;
          });
          if (err instanceof DuplicateGrabError) {
            toast(duplicateToast(err, () => doGrab(r, true), viewDownload));
            return;
          }
          const action = grabConflictDownloadId(err) !== null ? viewDownload : undefined;
          toast({
            message: grabError(err),
            tone: 'err',
            ...(action ? { action, durationMs: 6000 } : {}),
          });
        },
      },
    );
  });

  const searchNow = gate(() => {
    live.mutate(q.trim() && q.trim() !== title ? q.trim() : null);
  });

  return (
    <AdaptiveSheet
      selfScrolling
      open={open}
      onClose={onClose}
      label="Search releases"
      title="Search releases"
      sub={`Releases are downloads indexers offer. Looking for ${focus}.`}
      tall
      wide
      testID="releases-sheet"
    >
      <View style={{ paddingHorizontal: pad, paddingBottom: 12 }}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View
            style={{
              flex: 1,
              minWidth: 0,
              height: 44,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              paddingHorizontal: 12,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: t.input,
              backgroundColor: t.sunken,
            }}
          >
            <Search size={16} color={t.textMuted} />
            <TextInput
              disableFullscreenUI
              testID="releases-query"
              accessibilityLabel="Search query"
              value={q}
              onChangeText={setQ}
              onSubmitEditing={searchNow}
              returnKeyType="search"
              autoCapitalize="none"
              autoCorrect={false}
              style={{
                flex: 1,
                fontFamily: fonts.sans.regular,
                fontSize: 16,
                color: t.text,
                padding: 0,
              }}
            />
          </View>
          <Pressable
            testID="btn-search-indexers"
            accessibilityRole="button"
            accessibilityLabel="Search indexers now"
            disabled={live.isPending}
            onPress={searchNow}
            style={{
              height: 44,
              paddingHorizontal: 14,
              borderRadius: 12,
              justifyContent: 'center',
              backgroundColor: t.primary,
              opacity: live.isPending ? 0.6 : 1,
            }}
          >
            <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 14, color: t.primaryFg }}>
              Search indexers now
            </Text>
          </Pressable>
        </View>
        <View style={{ marginTop: 12, flexDirection: 'row', alignItems: 'center' }}>
          <Text style={{ flex: 1, fontFamily: fonts.sans.regular, fontSize: 14, color: t.text }}>
            Matches only
            {hidden > 0 && only ? (
              <Text style={{ color: t.textMuted }}>{` · ${hidden} hidden`}</Text>
            ) : null}
          </Text>
          <Toggle
            testID="releases-matches-only"
            accessibilityLabel="Matches only"
            on={only}
            onChange={setOnly}
          />
        </View>
      </View>
      <ScrollView
        style={{ flexShrink: 1, borderTopWidth: 1, borderTopColor: t.border }}
        contentContainerStyle={{
          paddingHorizontal: pad,
          paddingTop: 12,
          paddingBottom: 16,
          gap: 10,
        }}
        keyboardShouldPersistTaps="handled"
      >
        {live.isPending ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <ActivityIndicator size="small" color={t.textMuted} />
            <Text style={{ fontFamily: fonts.sans.regular, fontSize: 13.5, color: t.textMuted }}>
              Asking your indexers. This can take a moment.
            </Text>
          </View>
        ) : null}
        {live.isError ? (
          <View testID="releases-live-error" style={{ alignItems: 'center', paddingVertical: 12 }}>
            <AlertTriangle size={24} color={t.err} />
            <Text
              style={{ marginTop: 8, fontFamily: fonts.sans.semibold, fontSize: 15, color: t.text }}
            >
              {liveSearchError(live.error)}
            </Text>
            <Pressable accessibilityRole="button" onPress={searchNow} style={{ marginTop: 8 }}>
              <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: t.primary }}>
                Try again
              </Text>
            </Pressable>
          </View>
        ) : null}
        {stored.isLoading ? (
          <View style={{ paddingVertical: 32, alignItems: 'center' }}>
            <ActivityIndicator color={t.textMuted} />
          </View>
        ) : stored.isError ? (
          <Text
            style={{
              paddingVertical: 24,
              textAlign: 'center',
              fontFamily: fonts.sans.regular,
              fontSize: 14,
              color: t.textMuted,
            }}
          >
            Couldn’t load the stored releases.
          </Text>
        ) : list.length === 0 ? (
          <Text
            testID="releases-empty"
            style={{
              paddingVertical: 32,
              textAlign: 'center',
              fontFamily: fonts.sans.regular,
              fontSize: 14,
              color: t.textMuted,
            }}
          >
            {all.length === 0
              ? 'No releases seen yet. Search your indexers now, or add an alternate name in Settings.'
              : 'No release matches. Turn off "Matches only" to see the rest.'}
          </Text>
        ) : (
          list.map((r) => (
            <ReleaseCard
              key={r.key}
              r={r}
              testKey={r.source.kind === 'cached' ? String(r.source.releaseId) : r.key}
              state={state[r.key]}
              onGrab={() => doGrab(r, state[r.key] === 'confirm')}
              onConfirm={() => setState((s) => ({ ...s, [r.key]: 'confirm' }))}
            />
          ))
        )}
        <Text
          style={{
            paddingTop: 4,
            textAlign: 'center',
            fontFamily: fonts.sans.regular,
            fontSize: 12,
            color: t.textMuted,
          }}
        >
          Includes releases seen by automatic searches.
        </Text>
      </ScrollView>
    </AdaptiveSheet>
  );
}

function ReleaseCard({
  r,
  testKey,
  state,
  onGrab,
  onConfirm,
}: {
  r: ReleaseItem;
  testKey: string;
  state: 'grabbing' | 'grabbed' | 'confirm' | undefined;
  onGrab: () => void;
  onConfirm: () => void;
}) {
  const t = useTokens();
  const mono = { fontFamily: fonts.mono.regular, fontSize: 12, color: t.textMuted };
  let action: React.ReactNode;
  if (r.ownership === 'in-library') {
    action = (
      <SolidBadge bg={t.elevated2} fg={t.text}>
        On disk
      </SolidBadge>
    );
  } else if (r.ownership === 'downloading' || state === 'grabbed') {
    action = (
      <SolidBadge bg={t.info} fg={t.statusFg}>
        {state === 'grabbed' ? 'Grabbed' : 'Downloading'}
      </SolidBadge>
    );
  } else if (r.stale) {
    action = null;
  } else if (r.reason !== null || r.rejected !== null) {
    const force = r.rejected !== null && r.reason === null ? 'Grab anyway' : 'Force grab';
    action = (
      <Pressable
        testID={`btn-force-grab-${testKey}`}
        accessibilityRole="button"
        onPress={state === 'confirm' ? onGrab : onConfirm}
        disabled={state === 'grabbing'}
        style={{
          height: 36,
          paddingHorizontal: 12,
          justifyContent: 'center',
          borderRadius: 10,
          borderWidth: 1,
          borderColor: t.warn,
        }}
      >
        <Text
          style={{
            fontFamily: fonts.sans.medium,
            fontSize: 13,
            color: state === 'confirm' ? t.warn : t.text,
          }}
        >
          {state === 'grabbing' ? 'Grabbing' : state === 'confirm' ? 'Sure? Grab' : force}
        </Text>
      </Pressable>
    );
  } else {
    action = (
      <Pressable
        testID={`btn-grab-${testKey}`}
        accessibilityRole="button"
        accessibilityLabel={`Grab ${r.title}`}
        disabled={state === 'grabbing'}
        onPress={onGrab}
        style={{
          height: 36,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          paddingHorizontal: 12,
          borderRadius: 10,
          backgroundColor: t.primary,
        }}
      >
        {state === 'grabbing' ? (
          <ActivityIndicator size="small" color={t.primaryFg} />
        ) : (
          <Download size={14} color={t.primaryFg} />
        )}
        <Text style={{ fontFamily: fonts.sans.semibold, fontSize: 13, color: t.primaryFg }}>
          {state === 'grabbing' ? 'Grabbing' : 'Grab'}
        </Text>
      </Pressable>
    );
  }
  return (
    <View
      testID={`release-${testKey}`}
      style={{
        borderRadius: 16,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.surface,
        padding: 14,
      }}
    >
      <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, lineHeight: 19, color: t.text }}>
        {r.title}
      </Text>
      <View
        style={{
          marginTop: 6,
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          columnGap: 8,
          rowGap: 4,
        }}
      >
        <Text style={mono}>{r.indexer}</Text>
        <Text style={mono}>{`published ${ago(r.publishedAt)}`}</Text>
      </View>
      {r.stale ? (
        <Text
          style={{
            marginTop: 6,
            fontFamily: fonts.sans.regular,
            fontSize: 12.5,
            color: t.textMuted,
          }}
        >
          From a manga this series is no longer linked to, so it can’t be grabbed.
        </Text>
      ) : r.reason ? (
        <Text
          testID={`release-reason-${testKey}`}
          style={{
            marginTop: 6,
            fontFamily: fonts.sans.regular,
            fontSize: 12.5,
            color: t.textMuted,
          }}
        >
          {`Not a match: ${reasonLabel(r.reason)}`}
        </Text>
      ) : r.rejected ? (
        <Text
          testID={`release-rejected-${testKey}`}
          style={{
            marginTop: 6,
            fontFamily: fonts.sans.regular,
            fontSize: 12.5,
            color: t.textMuted,
          }}
        >
          {`Rejected: ${r.rejected}`}
        </Text>
      ) : null}
      <View style={{ marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {r.target ? (
          <View
            style={{
              borderRadius: 8,
              paddingHorizontal: 8,
              paddingVertical: 4,
              backgroundColor: t.elevated2,
            }}
          >
            <Text style={{ fontFamily: fonts.mono.medium, fontSize: 12, color: t.text }}>
              {r.target}
            </Text>
          </View>
        ) : null}
        <Text style={mono}>{formatBytes(r.sizeBytes)}</Text>
        <Text style={mono}>{`↑${r.seeders}`}</Text>
        <View style={{ flex: 1 }} />
        {r.score != null ? (
          <SolidBadge bg={r.score >= 85 ? t.ok : t.warn} fg={r.score >= 85 ? t.statusFg : t.warnOn}>
            {String(Math.round(r.score))}
          </SolidBadge>
        ) : null}
        {action}
      </View>
    </View>
  );
}
