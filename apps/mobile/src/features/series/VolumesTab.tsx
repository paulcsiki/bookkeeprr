import { useEffect, useState } from 'react';
import { Pressable, Text, View, type GestureResponderEvent } from 'react-native';
import { ArrowRight, BellOff, Download, Search } from 'lucide-react-native';
import { Cover, Section, Segmented } from '@/components/kit';
import type { SeriesAcquisition, SeriesChapter, SeriesDetail, Volume } from '@/api/schemas';
import { resolveAssetUri } from '@/api/asset';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { hueFromString } from '@/theme/color';
import { fluidColumns } from '@/features/library/tablet/model';
import { usePhoneLandscape } from '@/responsive/usePhoneLandscape';
import {
  liveCaption,
  livePct,
  monitoringOf,
  sortedVolumes,
  unitsFor,
  volumeLiveState,
  volumeState,
  type AcquiredUnit,
} from './model';
import { AcquisitionSlots } from './AcquisitionSlots';
import {
  Hint,
  ImportedBadge,
  ImportingBadge,
  Panel,
  SoftButton,
  SolidBadge,
  StateDot,
  UnitBar,
  useImportedFlash,
} from './parts';

type Filter = 'all' | 'disk' | 'missing';

/** A tap or long-press point in window coordinates (tablet context menus). */
export type PressPoint = { x: number; y: number };
const pointOf = (e: GestureResponderEvent): PressPoint => ({
  x: e.nativeEvent.pageX,
  y: e.nativeEvent.pageY,
});

/** Tablet volume grid: tiles at least this wide (design 124), 16 apart. */
export const VOLUME_TILE_MIN = 124;
const TILE_GAP = 16;

/**
 * Volumes / Issues / Books tab (mock `VolumesTab`): All / On disk / Not on
 * disk, a 3-column grid where owned items show their cover and missing ones a
 * dashed "Not on disk" tile, plus loose chapter files.
 * testIDs: `screen-series-volumes` (kept from the old Volumes screen),
 * `vol-${id}` per tile.
 */
export function VolumesTab({
  s,
  volumes,
  admin,
  serverUrl,
  loose,
  acquisition,
  onOpenActivity,
  onVolume,
  onFind,
  onFindAll,
  onReadChapter,
  fluid,
}: {
  s: SeriesDetail;
  /**
   * Tablet: a fluid grid of tiles at least `VOLUME_TILE_MIN` wide, measured
   * from the pane. Omitted = the phone's 3 columns.
   */
  fluid?: boolean | undefined;
  /** Volumes with the live acquisition overlay; defaults to the detail's own list. */
  volumes?: readonly AcquiredUnit<Volume>[] | undefined;
  admin: boolean;
  serverUrl: string;
  loose: readonly SeriesChapter[];
  acquisition?: SeriesAcquisition | undefined;
  onOpenActivity?: (() => void) | undefined;
  onVolume: (v: Volume, at?: PressPoint) => void;
  onFind: (v: Volume) => void;
  onFindAll: () => void;
  onReadChapter: (c: SeriesChapter) => void;
}) {
  const t = useTokens();
  const [f, setF] = useState<Filter>('all');
  const u = unitsFor(s.contentType);
  const vols = sortedVolumes(volumes ?? s.volumesList) as AcquiredUnit<Volume>[];
  const disk = vols.filter((v) => volumeLiveState(v) === 'owned');
  const miss = vols.filter((v) => volumeLiveState(v) !== 'owned');
  const list = f === 'all' ? vols : f === 'disk' ? disk : miss;
  // From the static detail, not the live overlay: polling flips missing tiles
  // to searching and back, which would pop the button in and out.
  const anyMissing = s.volumesList.some((v) => volumeState(v) === 'missing');
  // Latch the slot once shown so the grid below never jumps; with nothing
  // left to find the button stays in place, disabled.
  const [findSlot, setFindSlot] = useState(anyMissing);
  useEffect(() => {
    if (anyMissing) setFindSlot(true);
  }, [anyMissing]);
  const [gridW, setGridW] = useState(0);
  // A phone turned to landscape uses the same fluid grid (3 fixed columns
  // would make each tile taller than the window).
  const landscape = usePhoneLandscape();
  const fluidGrid = !!fluid || landscape;
  const cols = fluidGrid ? fluidColumns(gridW, VOLUME_TILE_MIN, TILE_GAP) : 3;
  const tileW = fluidGrid && gridW > 0 ? Math.floor((gridW - TILE_GAP * (cols - 1)) / cols) : undefined;
  const flashing = useImportedFlash(vols.map((v) => ({ id: v.id, state: volumeLiveState(v) })));

  return (
    <View testID="screen-series-volumes" style={{ paddingHorizontal: 20, paddingTop: 16 }}>
      <AcquisitionSlots
        acquisition={acquisition}
        kind="volume"
        seriesId={s.id}
        monitoring={monitoringOf(s)}
        hasNotOnDisk={miss.length > 0}
        one={u.one.toLowerCase()}
        many={u.many}
        admin={admin}
        onOpenActivity={onOpenActivity}
      />
      <Segmented
        size="sm"
        label="Show"
        value={f}
        onChange={setF}
        testID="volumes-filter"
        options={[
          { value: 'all', label: `All ${vols.length}` },
          { value: 'disk', label: `On disk ${disk.length}` },
          { value: 'missing', label: `Not on disk ${miss.length}` },
        ]}
      />
      {findSlot ? (
        <View style={{ marginTop: 12, flexDirection: 'row' }}>
          <SoftButton
            testID="btn-find-all-missing"
            icon={Search}
            label="Find all missing"
            onPress={onFindAll}
            disabled={!anyMissing}
          />
        </View>
      ) : null}
      {list.length === 0 ? (
        <Text
          style={{
            paddingVertical: 40,
            textAlign: 'center',
            fontFamily: fonts.sans.regular,
            fontSize: 14,
            color: t.textMuted,
          }}
        >
          {f === 'disk'
            ? `No ${u.many} on disk yet.`
            : f === 'missing'
              ? `Every ${u.one.toLowerCase()} is on disk.`
              : `No ${u.many} known yet.`}
        </Text>
      ) : (
        <View
          onLayout={fluidGrid ? (e) => setGridW(e.nativeEvent.layout.width) : undefined}
          style={{
            marginTop: 16,
            flexDirection: 'row',
            flexWrap: 'wrap',
            columnGap: fluidGrid ? TILE_GAP : 12,
            rowGap: fluidGrid ? 20 : 16,
          }}
        >
          {list.map((v) => (
            <VolumeTile
              key={v.id}
              v={v}
              s={s}
              serverUrl={serverUrl}
              imported={flashing.has(v.id)}
              width={tileW}
              onLongPress={(e) => onVolume(v, pointOf(e))}
              onPress={(e) => {
                const st = volumeLiveState(v);
                if (st === 'missing') onFind(v);
                else onVolume(v, pointOf(e));
              }}
            />
          ))}
        </View>
      )}
      {loose.length > 0 && f !== 'disk' ? (
        <Section title="Not in a volume yet">
          <View style={{ marginTop: -4, marginBottom: 8 }}>
            <Hint>Chapter files waiting for their volume to come out.</Hint>
          </View>
          <Panel testID="loose-chapters">
            {loose.map((c, i) => (
              <View
                key={c.id}
                style={{
                  minHeight: 52,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  paddingHorizontal: 14,
                  borderTopWidth: i === 0 ? 0 : 1,
                  borderTopColor: t.border,
                }}
              >
                <Text style={{ fontFamily: fonts.mono.medium, fontSize: 13, color: t.text }}>
                  Ch. {c.number}
                </Text>
                <Text
                  style={{
                    flex: 1,
                    fontFamily: fonts.mono.regular,
                    fontSize: 12,
                    color: t.textMuted,
                  }}
                >
                  {c.released ?? ''}
                </Text>
                {c.fileId != null ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Read chapter ${c.number}`}
                    onPress={() => onReadChapter(c)}
                    style={{
                      height: 36,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      paddingHorizontal: 12,
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: t.border,
                      backgroundColor: t.elevated,
                    }}
                  >
                    <Text style={{ fontFamily: fonts.sans.medium, fontSize: 13, color: t.text }}>
                      Read
                    </Text>
                    <ArrowRight size={14} color={t.text} />
                  </Pressable>
                ) : null}
              </View>
            ))}
          </Panel>
        </Section>
      ) : null}
    </View>
  );
}

function VolumeTile({
  v,
  s,
  serverUrl,
  imported,
  width,
  onPress,
  onLongPress,
}: {
  v: AcquiredUnit<Volume>;
  s: SeriesDetail;
  serverUrl: string;
  imported: boolean;
  /** Tile width in px (tablet fluid grid); default is the phone's 30.5%. */
  width?: number | undefined;
  onPress: (e: GestureResponderEvent) => void;
  onLongPress: (e: GestureResponderEvent) => void;
}) {
  const t = useTokens();
  const u = unitsFor(s.contentType);
  const st = volumeLiveState(v);
  const audio = s.contentType === 'audio';
  const date = v.publishedAt ? v.publishedAt.slice(0, 10) : null;
  const n = String(v.number);
  const caption = liveCaption(st, v);
  const covered = st === 'owned' || st === 'downloading' || st === 'importing';
  const label =
    st === 'owned'
      ? `${audio ? 'Listen to' : 'Read'} ${u.one.toLowerCase()} ${n}`
      : st === 'missing'
        ? `${u.one} ${n}, not on disk`
        : st === 'upcoming'
          ? `${u.one} ${n}, not out yet`
          : st === 'downloading'
            ? `${u.one} ${n}, downloading`
            : `${u.one} ${n}, ${caption.toLowerCase()}`;
  return (
    <Pressable
      testID={`vol-${v.id}`}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => ({ width: width ?? '30.5%', opacity: pressed ? 0.8 : 1 })}
    >
      <View
        testID={`unit-tile-${v.id}`}
        accessibilityLabel={caption}
        style={{ width: '100%', aspectRatio: 2 / 3, overflow: 'hidden', borderRadius: 8 }}
      >
        {covered ? (
          <View style={{ flex: 1, opacity: st === 'downloading' || st === 'importing' ? 0.6 : 1 }}>
            <Cover
              uri={
                resolveAssetUri(serverUrl, v.coverUrl ?? null) ??
                (st === 'owned' ? s.coverUrl : null)
              }
              hue={hueFromString(`${s.title}${n}`)}
              title={`${u.one} ${n}`}
              type={s.contentType}
            />
          </View>
        ) : (
          <View
            testID={`vol-missing-${v.id}`}
            style={{
              flex: 1,
              borderRadius: 8,
              borderWidth: 1,
              borderStyle: 'dashed',
              borderColor: t.border,
              backgroundColor: t.elevated,
              alignItems: 'center',
              justifyContent: 'center',
              padding: 4,
            }}
          >
            <Text style={{ fontFamily: fonts.display.semibold, fontSize: 24, color: t.textMuted }}>
              {n}
            </Text>
            <View style={{ marginTop: 2, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              {st === 'searching' ? <StateDot testID={`unit-dot-${v.id}`} color={t.warn} /> : null}
              {st === 'unmonitored' ? (
                <View testID={`unit-bell-off-${v.id}`}>
                  <BellOff size={11} color={t.textMuted} strokeWidth={2} />
                </View>
              ) : null}
              <Text
                numberOfLines={1}
                style={{ fontFamily: fonts.sans.regular, fontSize: 11, color: t.textMuted }}
              >
                {caption}
              </Text>
            </View>
            {st === 'missing' ? (
              <View style={{ marginTop: 8 }}>
                <SolidBadge bg={t.primary} fg={t.primaryFg} icon={Search}>
                  Find
                </SolidBadge>
              </View>
            ) : null}
          </View>
        )}
        <View style={{ position: 'absolute', left: 6, top: 6 }}>
          {v.read === 'finished' && st === 'owned' ? (
            <SolidBadge bg={t.ok} fg={t.statusFg}>
              {audio ? 'Listened' : 'Read'}
            </SolidBadge>
          ) : v.read === 'reading' && st === 'owned' ? (
            <SolidBadge bg={t.primary} fg={t.primaryFg}>
              Reading
            </SolidBadge>
          ) : null}
        </View>
        <View style={{ position: 'absolute', left: 6, bottom: 8 }}>
          {st === 'downloading' ? (
            <SolidBadge bg={t.info} fg={t.statusFg} icon={Download}>
              {livePct(v) != null ? `${livePct(v)}%` : 'Downloading'}
            </SolidBadge>
          ) : st === 'importing' ? (
            <ImportingBadge />
          ) : st === 'owned' && imported ? (
            <ImportedBadge />
          ) : st === 'upcoming' && date ? (
            <SolidBadge bg={t.warn} fg={t.warnOn}>
              {date}
            </SolidBadge>
          ) : null}
        </View>
        {st === 'downloading' ? <UnitBar id={v.id} pct={livePct(v)} /> : null}
        {st === 'importing' ? <UnitBar id={v.id} pct={null} /> : null}
      </View>
      <Text style={{ marginTop: 6, fontFamily: fonts.sans.medium, fontSize: 13, color: t.text }}>
        {u.one} {n}
      </Text>
      <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11, color: t.textMuted }}>
        {st === 'upcoming' ? 'Upcoming' : (date ?? ' ')}
      </Text>
    </Pressable>
  );
}
