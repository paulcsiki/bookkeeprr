import type { ReactNode } from 'react';
import { View, Text, Pressable, type GestureResponderEvent } from 'react-native';
import { BellOff, BookOpen, Check, Download, Folder, Headphones } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { Cover } from '@/components/Cover';
import {
  Badge,
  TypePill,
  menuAccessibilityProps,
  useDeviceNoun,
  type MenuItem,
} from '@/components/kit';
import { useAuth } from '@/auth/AuthContext';
import { resolveAssetUri } from '@/api/asset';
import type { SeriesSummary } from '@/api/schemas';
import {
  availabilityText,
  canRead,
  coverCluster,
  coverPill,
  freshLabel,
  readButtonLabel,
  seriesCardA11yLabel,
  seriesDotState,
} from './cardStatus';
import { AvailabilityLine, CoverStatusDot, NewChip } from './StatusChips';

interface Props {
  series: SeriesSummary;
  onPress: () => void;
  /** Phone long-press: iOS series actions sheet, Android selection (tablet: drag). */
  onLongPress?: ((e: GestureResponderEvent) => void) | undefined;
  /** Long-press delay in ms (tablet context menus use 450). */
  delayLongPress?: number | undefined;
  /** The long-press menu's items, offered as accessibility actions too. */
  menuItems?: readonly MenuItem[] | undefined;
  /** "this phone" / "this iPad" / "this tablet" for the saved-copy disc label. */
  deviceName?: string | undefined;
  /** 0-1 progress value when a download is actively running for this series. */
  downloadProgress?: number | null | undefined;
  /** Saved on this phone (offline copy). */
  onPhone?: boolean | undefined;
  /** Android contextual selection: this card is selected. */
  selected?: boolean | undefined;
  /** Flat mode: the group path shown under the meta line. */
  groupPath?: string | undefined;
  /**
   * Narrow grid (phone, 3 columns): short footer wording and, when a series is
   * both new and unmonitored, no NEW chip (the ring alone). Tablets pass false.
   */
  narrow?: boolean | undefined;
  /** Small covers (4 columns): smaller status chips, no NEW chip (ring only). */
  compact?: boolean | undefined;
  /** Hidden while exactly one content type is selected. */
  showType?: boolean | undefined;
  /** Opens the reader / player; shows the Read button when something is on disk. */
  onRead?: (() => void) | undefined;
}

/** Diameter of the cover's Read / Listen / Resume button. */
const READ_BUTTON = 32;

/** Small round badge on a cover corner (mock 20px `elevated-2` disc). */
export function CornerDisc({
  children,
  bg,
  label,
  bordered = false,
  size = 20,
}: {
  children: ReactNode;
  bg: string;
  label: string;
  /** Hairline border (the card-coloured chips in the status cluster). */
  bordered?: boolean | undefined;
  size?: number | undefined;
}) {
  const t = useTokens();
  return (
    <View
      accessibilityLabel={label}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: bg,
        borderWidth: bordered ? 1 : 0,
        borderColor: t.border,
      }}
    >
      {children}
    </View>
  );
}

/** Selection ring + check for Android contextual selection. */
export function SelectedMark() {
  const t = useTokens();
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        borderRadius: 8,
        borderWidth: 3,
        borderColor: t.primary,
        alignItems: 'flex-end',
        padding: 6,
        zIndex: 5,
      }}
    >
      <View
        style={{
          width: 22,
          height: 22,
          borderRadius: 11,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: t.primary,
        }}
      >
        <Check size={14} color={t.primaryFg} strokeWidth={3} />
      </View>
    </View>
  );
}

/**
 * Library grid card (mock `SeriesCard`, card status rule + usability pass
 * 2026-11-22). The card is one tap target that opens the series. Cover: type
 * pill top-left (hidden while one content type is selected) with the
 * on-this-phone marker under it; top-right cluster of the not-monitored bell,
 * the NEW chip and the on-disk status dot (ring when a release landed this
 * week); a pill at the bottom only while downloading or on error; the finished
 * tick in primary. Below: title (2 lines) and one availability line.
 *
 * The round Read / Listen / Resume button at the cover's bottom-right is a
 * SIBLING of the card's Pressable (never nested), so both stay separate
 * accessibility elements with their own testIDs.
 */
export function GridCard({
  series,
  onPress,
  onLongPress,
  delayLongPress,
  menuItems,
  deviceName: deviceNameProp,
  onRead,
  downloadProgress,
  onPhone,
  selected,
  groupPath,
  narrow = true,
  compact = false,
  showType = true,
}: Props) {
  const t = useTokens();
  const fallbackDevice = useDeviceNoun();
  const deviceName = deviceNameProp ?? fallbackDevice;
  const { state } = useAuth();
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';
  const coverUri = resolveAssetUri(serverUrl, series.coverUrl);
  const dot = seriesDotState(series, downloadProgress);
  const pill = coverPill(series, downloadProgress);
  const cluster = coverCluster(series, narrow, compact);
  const fresh = freshLabel(series) ?? '';
  const finished = series.readState === 'finished';
  const readable = !!onRead && selected === undefined && canRead(series);
  const readLabel = readButtonLabel(series);
  const ReadIcon = series.contentType === 'audio' ? Headphones : BookOpen;
  return (
    <View>
      <Pressable
        testID={`grid-card-${series.id}`}
        onPress={onPress}
        onLongPress={onLongPress}
        delayLongPress={delayLongPress}
        {...menuAccessibilityProps(menuItems)}
        accessibilityRole="button"
        accessibilityLabel={seriesCardA11yLabel(series, downloadProgress, !!onPhone, deviceName)}
        accessibilityState={selected === undefined ? undefined : { selected }}
        style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}
      >
        <Cover uri={coverUri} type={series.contentType} title={series.title}>
          <View
            style={{
              position: 'absolute',
              top: 6,
              left: 6,
              zIndex: 2,
              alignItems: 'flex-start',
              gap: 4,
            }}
          >
            {showType ? <TypePill type={series.contentType} size="xs" /> : null}
            {onPhone ? (
              <CornerDisc bg={t.surface} label={`On ${deviceName}`} bordered>
                <Download size={12} color={t.text} />
              </CornerDisc>
            ) : null}
          </View>
          <View
            testID={`grid-card-status-${series.id}`}
            style={{
              position: 'absolute',
              top: 6,
              right: 6,
              zIndex: 2,
              alignItems: 'flex-end',
              gap: 4,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              {cluster.eye && !compact ? (
                <CornerDisc bg={t.surface} label="Not monitored" bordered size={24}>
                  <BellOff size={12} color={t.textMuted} />
                </CornerDisc>
              ) : null}
              {cluster.newChip && !narrow ? (
                <NewChip testID={`grid-card-new-${series.id}`} label={fresh} />
              ) : null}
              <CoverStatusDot
                testID={`grid-card-dot-${series.id}`}
                state={dot}
                fresh={cluster.ring}
                size={compact ? 'sm' : 'md'}
              />
            </View>
            {/* Phone grid: the cover is too narrow for the type pill, NEW and
                the dot on one line, so NEW sits under the dot. */}
            {cluster.newChip && narrow ? (
              <NewChip testID={`grid-card-new-${series.id}`} label={fresh} />
            ) : null}
            {/* Small covers: the bell moves under the dot too. */}
            {cluster.eye && compact ? (
              <CornerDisc bg={t.surface} label="Not monitored" bordered size={18}>
                <BellOff size={11} color={t.textMuted} />
              </CornerDisc>
            ) : null}
          </View>
          {pill ? (
            <View
              testID={`grid-card-health-${series.id}`}
              style={{
                position: 'absolute',
                // Small covers: above the Read button so the two never collide.
                bottom: compact && readable ? 6 + READ_BUTTON + 4 : 8,
                left: 6,
                zIndex: 2,
              }}
            >
              <Badge
                testID={`grid-card-badge-${series.id}`}
                tone={pill.tone}
                icon={pill.downloading ? Download : undefined}
              >
                {pill.label}
              </Badge>
            </View>
          ) : null}
          {finished ? (
            <View
              style={{
                position: 'absolute',
                bottom: readable ? 12 : 8,
                right: readable ? 6 + READ_BUTTON + 4 : 6,
                zIndex: 2,
              }}
            >
              <CornerDisc bg={t.primary} label="Finished">
                <Check size={12} color={t.primaryFg} strokeWidth={3} />
              </CornerDisc>
            </View>
          ) : null}
          {selected ? <SelectedMark /> : null}
        </Cover>
        <Text
          numberOfLines={2}
          style={{
            marginTop: 6,
            fontFamily: fonts.sans.semibold,
            fontSize: 13,
            lineHeight: 17,
            color: t.text,
          }}
        >
          {series.title}
        </Text>
        <AvailabilityLine
          testID={`grid-card-avail-${series.id}`}
          state={dot}
          text={availabilityText(series, { short: narrow, liveProgress: downloadProgress })}
        />
        {groupPath ? (
          <View style={{ marginTop: 2, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Folder size={12} color={t.textMuted} />
            <Text
              numberOfLines={1}
              style={{ flex: 1, fontFamily: fonts.sans.regular, fontSize: 11, color: t.textMuted }}
            >
              {groupPath}
            </Text>
          </View>
        ) : null}
      </Pressable>
      {readable ? (
        // Overlay matching the cover's box; only the button takes touches.
        <View
          pointerEvents="box-none"
          style={{ position: 'absolute', top: 0, left: 0, right: 0, aspectRatio: 2 / 3 }}
        >
          <Pressable
            testID={`grid-card-read-${series.id}`}
            accessibilityRole="button"
            accessibilityLabel={`${readLabel}: ${series.title}`}
            onPress={onRead}
            hitSlop={6}
            style={({ pressed }) => ({
              position: 'absolute',
              right: 6,
              bottom: 6,
              width: READ_BUTTON,
              height: READ_BUTTON,
              borderRadius: READ_BUTTON / 2,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: t.primary,
              transform: [{ scale: pressed ? 0.94 : 1 }],
            })}
          >
            <ReadIcon size={16} color={t.primaryFg} />
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}
