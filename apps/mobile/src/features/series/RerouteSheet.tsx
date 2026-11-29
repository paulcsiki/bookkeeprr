// Move (re-route) a misfiled file to another unit or series. Admin only; the
// caller hides the entry points for members. One sheet, three steps on one
// scroll: the file(s), the destination series, and where in it.
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { formatBytes } from '@bookkeeprr/logic';
import {
  AdaptiveSheet,
  Cover,
  Segmented,
  Skeleton,
  TextField,
  TypePill,
  toast,
} from '@/components/kit';
import type { ContentType, SeriesDetail } from '@/api/schemas';
import { useLibrarySearch } from '@/api/hooks/useLibrarySearch';
import {
  rerouteErrorMessage,
  RerouteFailure,
  rerouteSourceGone,
  useRerouteFile,
  type RerouteTarget,
} from '@/api/hooks/useRerouteFile';
import type { LibraryFileRerouteResponse } from '@/api/schemas';
import { useIsOnline } from '@/features/system/online';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { hueFromString } from '@/theme/color';
import { TRANSPARENT } from '@/theme/color';
import {
  rerouteNumberError,
  rerouteTargetLabel,
  rerouteUnits,
  unitLabel,
  type RerouteKind,
} from './model';
import { Hint } from './parts';
import { SheetPrimary } from './sheets';
import { dropMovedAudioCopy, relabelOfflineCopy } from './offlineRelabel';

export type RerouteFile = { id: number; format: string | null; sizeBytes: number | null };

/** The owned unit a file is moved out of. */
export type RerouteSource = {
  kind: 'volume' | 'chapter';
  /** Volume or chapter number as shown ("3", "12.5"). */
  number: string;
  /** The volume row id (volume units), for the audio offline copy. */
  volumeId?: number | undefined;
  files: RerouteFile[];
};

type Dest = { id: number; title: string; contentType: ContentType; coverUrl: string | null };

/** "Vol. 3", "#3", "Book 3", "Part 3" for volume units; "Ch. 12" for chapters. */
export function sourceLabel(ct: ContentType, src: Pick<RerouteSource, 'kind' | 'number'>): string {
  return src.kind === 'chapter' ? `Ch. ${src.number}` : unitLabel(ct, src.number);
}

function fileFactsLine(f: RerouteFile): string {
  return [f.format?.toUpperCase() ?? null, f.sizeBytes ? formatBytes(f.sizeBytes) : null]
    .filter(Boolean)
    .join(' · ');
}

/**
 * Offline copies follow the move: relabel file-keyed copies, and drop a
 * volume-keyed audio copy once every file of the volume has left it (a
 * partial move keeps the copy: most of its tracks are still there).
 */
export async function settleOfflineCopies(
  s: Pick<SeriesDetail, 'contentType'>,
  source: RerouteSource,
  moved: LibraryFileRerouteResponse[],
  dest: Dest,
  kind: RerouteKind,
  n: string,
  /** Every file of the source unit has moved (this call plus earlier ones). */
  allMoved: boolean,
): Promise<void> {
  const volumeLabel = kind === 'chapter' ? `Ch. ${n}` : unitLabel(dest.contentType, n);
  for (const m of moved) {
    await relabelOfflineCopy(`page:file:${m.libraryFileId}`, {
      seriesId: dest.id,
      seriesName: dest.title,
      volumeLabel,
    });
  }
  if (
    allMoved &&
    s.contentType === 'audio' &&
    source.kind === 'volume' &&
    source.volumeId != null
  ) {
    if (await dropMovedAudioCopy(source.volumeId)) {
      toast({ message: 'Removed the offline copy; download it again from its new place.' });
    }
  }
}

export function RerouteSheet({
  s,
  source,
  onClose,
  onGone,
}: {
  s: SeriesDetail;
  /** Null when closed. */
  source: RerouteSource | null;
  onClose: () => void;
  /** The file or series no longer exists (404): the caller refetches. */
  onGone?: (() => void) | undefined;
}) {
  const t = useTokens();
  const online = useIsOnline();
  const move = useRerouteFile();
  const busy = move.isPending;
  const current: Dest = {
    id: s.id,
    title: s.title,
    contentType: s.contentType,
    coverUrl: s.coverUrl,
  };

  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [dest, setDest] = useState<Dest>(current);
  const [kind, setKind] = useState<RerouteKind>('volume');
  const [n, setN] = useState('');
  const [chosen, setChosen] = useState<Set<number>>(new Set());
  const [movedIds, setMovedIds] = useState<Set<number>>(new Set());
  const [error, setError] = useState<string | null>(null);

  // A new source resets the form.
  const sourceKey = source ? `${source.kind}:${source.files.map((f) => f.id).join(',')}` : '';
  useEffect(() => {
    setQ('');
    setTerm('');
    setDest(current);
    setKind('volume');
    setN('');
    setChosen(new Set(source?.files.map((f) => f.id) ?? []));
    setMovedIds(new Set());
    setError(null);
  }, [sourceKey]);

  useEffect(() => {
    const id = setTimeout(() => setTerm(q.trim()), 250);
    return () => clearTimeout(id);
  }, [q]);
  const search = useLibrarySearch(term);
  const hits: Dest[] = (term ? (search.data?.series ?? []) : [])
    .filter((h) => h.id !== s.id)
    .map((h) => ({
      id: h.id,
      title: h.title,
      contentType: h.contentType,
      coverUrl: h.coverUrl ?? null,
    }));

  const units = rerouteUnits(dest.contentType);
  const unit = units.find((u) => u.kind === kind) ?? units[0]!;
  const files = (source?.files ?? []).filter((f) => !movedIds.has(f.id));
  const picked = files.filter((f) => chosen.has(f.id));
  const numberError = n.trim() === '' ? null : rerouteNumberError(unit.kind, n);
  const valid = n.trim() !== '' && numberError === null && picked.length > 0;
  const where = rerouteTargetLabel(dest.contentType, unit.kind, n.trim());
  const from = source ? sourceLabel(s.contentType, source) : '';

  const pick = (d: Dest) => {
    setDest(d);
    setError(null);
    const next = rerouteUnits(d.contentType);
    if (!next.some((u) => u.kind === kind)) setKind(next[0]!.kind);
  };

  const submit = () => {
    if (!source || !valid || busy || !online) return;
    setError(null);
    const num = n.trim();
    const target: RerouteTarget =
      unit.kind === 'volume'
        ? { seriesId: dest.id, volumeNumber: Number(num) }
        : { seriesId: dest.id, chapterNumber: num };
    // Earlier partial moves count too: the last files leaving empty the unit.
    const coversAll = (moved: LibraryFileRerouteResponse[]) => {
      const gone = new Set([...movedIds, ...moved.map((m) => m.libraryFileId)]);
      return source.files.every((f) => gone.has(f.id));
    };
    move.mutate(
      { fromSeriesId: s.id, fileIds: picked.map((f) => f.id), target },
      {
        onSuccess: (moved) => {
          void settleOfflineCopies(s, source, moved, dest, unit.kind, num, coversAll(moved));
          const destTitle = dest.id === s.id ? s.title : dest.title;
          toast({
            message:
              moved.length > 1
                ? `Moved ${moved.length} files to ${where} of ${destTitle}.`
                : `Moved to ${where} of ${destTitle}.`,
          });
          onClose();
        },
        onError: (err) => {
          const moved = err instanceof RerouteFailure ? err.moved : [];
          if (moved.length > 0) {
            void settleOfflineCopies(s, source, moved, dest, unit.kind, num, coversAll(moved));
            setMovedIds((prev) => new Set([...prev, ...moved.map((m) => m.libraryFileId)]));
          }
          const msg = rerouteErrorMessage(err);
          // The file row is gone (file-not-found, or a plain 404 from an older
          // server): close. A source-missing or series-not-found 404 keeps the
          // sheet open with its hint; the hook refetches either way.
          if (rerouteSourceGone(err)) {
            toast({ message: msg, tone: 'err' });
            onClose();
            onGone?.();
            return;
          }
          setError(
            moved.length > 0 ? `Moved ${moved.length} of ${picked.length} files. ${msg}` : msg,
          );
        },
      },
    );
  };

  const destRow = (d: Dest, pinned: boolean) => {
    const selected = dest.id === d.id;
    return (
      <Pressable
        key={d.id}
        testID={pinned ? 'reroute-dest-current' : `reroute-dest-${d.id}`}
        accessibilityRole="radio"
        accessibilityState={{ selected }}
        accessibilityLabel={pinned ? `This series, ${d.title}` : d.title}
        onPress={() => pick(d)}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          minHeight: 56,
          paddingHorizontal: 12,
          paddingVertical: 8,
          borderTopWidth: pinned ? 0 : 1,
          borderTopColor: t.border,
          backgroundColor: pressed ? t.hover : TRANSPARENT,
        })}
      >
        <View style={{ width: 32 }}>
          <Cover uri={d.coverUrl} hue={hueFromString(d.title)} type={d.contentType} radius={4} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          {pinned ? (
            <Text style={{ fontFamily: fonts.sans.medium, fontSize: 12, color: t.textMuted }}>
              This series
            </Text>
          ) : null}
          <Text
            numberOfLines={1}
            style={{ fontFamily: fonts.sans.regular, fontSize: 15, color: t.text }}
          >
            {d.title}
          </Text>
        </View>
        <TypePill type={d.contentType} size="xs" testID={`reroute-dest-pill-${d.id}`} />
        <View style={{ width: 20, alignItems: 'center' }}>
          {selected ? <Check size={18} color={t.primary} strokeWidth={2.5} /> : null}
        </View>
      </Pressable>
    );
  };

  return (
    <AdaptiveSheet
      selfScrolling
      open={source !== null}
      // Not dismissible while the move runs: a half-seen result is worse.
      onClose={busy ? () => undefined : onClose}
      label="Move file"
      title="Move file"
      tall
      avoidKeyboard
      testID="reroute-sheet"
    >
      {source ? (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24, gap: 20 }}
        >
          {/* 1. File */}
          <View style={{ gap: 8 }}>
            <Text
              testID="reroute-facts"
              style={{ fontFamily: fonts.mono.regular, fontSize: 13, color: t.textMuted }}
            >
              {files.length === 1
                ? [from, fileFactsLine(files[0]!)].filter(Boolean).join(' · ')
                : `${from} · ${files.length} files`}
            </Text>
            {files.length > 1 ? (
              <View
                style={{
                  borderRadius: 14,
                  borderWidth: 1,
                  borderColor: t.border,
                  backgroundColor: t.elevated,
                  overflow: 'hidden',
                }}
              >
                {files.map((f, i) => {
                  const on = chosen.has(f.id);
                  return (
                    <Pressable
                      key={f.id}
                      testID={`reroute-file-${f.id}`}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on, disabled: busy }}
                      disabled={busy}
                      onPress={() =>
                        setChosen((prev) => {
                          const next = new Set(prev);
                          if (on) next.delete(f.id);
                          else next.add(f.id);
                          return next;
                        })
                      }
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 12,
                        minHeight: 48,
                        paddingHorizontal: 12,
                        borderTopWidth: i === 0 ? 0 : 1,
                        borderTopColor: t.border,
                      }}
                    >
                      <View
                        style={{
                          width: 22,
                          height: 22,
                          borderRadius: 6,
                          borderWidth: 2,
                          borderColor: on ? t.primary : t.input,
                          backgroundColor: on ? t.primary : TRANSPARENT,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        {on ? <Check size={14} color={t.primaryFg} strokeWidth={3} /> : null}
                      </View>
                      <Text style={{ fontFamily: fonts.mono.regular, fontSize: 13, color: t.text }}>
                        {`File ${i + 1}${fileFactsLine(f) ? ` · ${fileFactsLine(f)}` : ''}`}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
          </View>

          {/* 2. Destination series */}
          <View style={{ gap: 8 }}>
            <TextField
              label="Destination series"
              value={q}
              onChangeText={setQ}
              placeholder="Search your library"
              autoCapitalize="none"
              autoCorrect={false}
              testID="reroute-search"
            />
            <View
              style={{
                borderRadius: 14,
                borderWidth: 1,
                borderColor: t.border,
                backgroundColor: t.elevated,
                overflow: 'hidden',
              }}
            >
              {destRow(current, true)}
              {dest.id !== s.id && !hits.some((h) => h.id === dest.id)
                ? destRow(dest, false)
                : null}
              {term && search.isLoading ? (
                <View testID="reroute-search-loading" style={{ padding: 12, gap: 10 }}>
                  <Skeleton height={36} />
                  <Skeleton height={36} />
                </View>
              ) : term && search.isError ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12 }}>
                  <Text
                    style={{ flex: 1, fontFamily: fonts.sans.regular, fontSize: 14, color: t.err }}
                  >
                    Couldn’t search the library.
                  </Text>
                  <Pressable
                    testID="reroute-search-retry"
                    accessibilityRole="button"
                    onPress={() => void search.refetch()}
                  >
                    <Text style={{ fontFamily: fonts.sans.medium, fontSize: 14, color: t.primary }}>
                      Retry
                    </Text>
                  </Pressable>
                </View>
              ) : term && search.isSuccess && hits.length === 0 ? (
                <Text
                  testID="reroute-search-empty"
                  style={{
                    padding: 12,
                    fontFamily: fonts.sans.regular,
                    fontSize: 14,
                    color: t.textMuted,
                  }}
                >
                  No series match.
                </Text>
              ) : (
                hits.map((h) => destRow(h, false))
              )}
            </View>
          </View>

          {/* 3. Where */}
          <View style={{ gap: 12 }}>
            {units.length > 1 ? (
              <Segmented
                size="sm"
                label="Move to a"
                testID="reroute-kind"
                value={unit.kind}
                onChange={(k) => {
                  setKind(k);
                  setError(null);
                }}
                options={units.map((u) => ({ value: u.kind, label: u.label }))}
              />
            ) : null}
            <TextField
              label={unit.field}
              value={n}
              onChangeText={(v) => {
                setN(v);
                setError(null);
              }}
              keyboardType={unit.kind === 'volume' ? 'number-pad' : 'default'}
              autoCapitalize="none"
              autoCorrect={false}
              mono
              error={numberError ?? undefined}
              testID="reroute-number"
            />
          </View>

          {/* 4. Move */}
          <View style={{ gap: 10 }}>
            {dest.id !== s.id && valid ? (
              <Text
                testID="reroute-confirm"
                style={{ fontFamily: fonts.sans.regular, fontSize: 14, color: t.text }}
              >
                {`Move ${from} of ${s.title} to ${where} of ${dest.title}?`}
              </Text>
            ) : null}
            {error ? (
              <Text
                testID="reroute-error"
                accessibilityLiveRegion="polite"
                style={{ fontFamily: fonts.sans.regular, fontSize: 14, color: t.err }}
              >
                {error}
              </Text>
            ) : null}
            {!online ? <Hint>Connect to move files</Hint> : null}
            <SheetPrimary
              testID="reroute-submit"
              label={busy ? 'Moving' : 'Move'}
              busy={busy}
              disabled={!valid || busy || !online}
              onPress={submit}
            />
          </View>
        </ScrollView>
      ) : null}
    </AdaptiveSheet>
  );
}
