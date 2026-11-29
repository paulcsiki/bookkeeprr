import type { ReactNode } from 'react';
import { View, Text, Pressable, ScrollView, type GestureResponderEvent } from 'react-native';
import { Folder, MoreHorizontal, MoreVertical } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { mixSolid, TRANSPARENT } from '@/theme/color';
import { Eyebrow, useKitPlatform } from '@/components/kit';
import { Cover } from '@/components/Cover';
import { useAuth } from '@/auth/AuthContext';
import { resolveAssetUri } from '@/api/asset';
import type { ContentType } from '@/api/schemas';
import { LibraryRowShell } from './ListRow';
import type { GroupNode } from './groups/lib';

export interface FanCover {
  id: number;
  title: string;
  coverUrl: string | null;
  contentType: ContentType;
}

const ROT: Record<number, number[]> = { 1: [0], 2: [-8, 8], 3: [-11, 0, 11] };

/** Up to three covers fanned in the middle of a folder tile (mock `Fan`). */
function Fan({ covers }: { covers: FanCover[] }) {
  const t = useTokens();
  const { state } = useAuth();
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';
  if (covers.length === 0) {
    return (
      <View style={{ alignItems: 'center', gap: 6 }}>
        <View
          style={{
            width: 36,
            height: 36,
            borderRadius: 12,
            borderWidth: 1,
            borderStyle: 'dashed',
            borderColor: t.border,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Folder size={16} color={t.textMuted} />
        </View>
        <Text
          style={{
            fontFamily: fonts.mono.regular,
            fontSize: 9.5,
            letterSpacing: 1.3,
            color: t.textMuted,
          }}
        >
          EMPTY
        </Text>
      </View>
    );
  }
  const shown = covers.slice(0, 3);
  const rot = ROT[shown.length] ?? [0];
  return (
    <View style={{ width: '62%', aspectRatio: 2 / 3 }}>
      {shown.map((c, i) => (
        <View
          key={c.id}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: i === 1 ? 3 : 1,
            transform: [{ rotate: `${rot[i] ?? 0}deg` }, { translateX: (rot[i] ?? 0) * 0.6 }],
            shadowColor: t.scrim,
            shadowOpacity: 0.4,
            shadowRadius: 6,
            shadowOffset: { width: 0, height: 4 },
            elevation: 4,
          }}
        >
          <Cover
            uri={resolveAssetUri(serverUrl, c.coverUrl)}
            type={c.contentType}
            title={c.title}
            size="sm"
            radius={6}
          />
        </View>
      ))}
    </View>
  );
}

interface Props {
  group: GroupNode;
  fan: FanCover[];
  subline: string;
  onPress: () => void;
  onLongPress?: (() => void) | undefined;
  /** Tablet drag-and-drop: a dragged cover hovers this folder. */
  hot?: boolean | undefined;
}

/**
 * Folder tile in the grid (mock `GroupCard`): `elevated` 2/3 tile with a
 * folder glyph and a fan of up to three covers; name + mono counts below.
 * testID `group-row-${id}` (kept for the real-server Maestro flows).
 */
export function GroupCard({ group, fan, subline, onPress, onLongPress, hot }: Props) {
  const t = useTokens();
  return (
    <Pressable
      testID={`group-row-${group.id}`}
      accessibilityRole="button"
      accessibilityLabel={`Group ${group.name}, ${subline}`}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => ({ opacity: pressed ? 0.8 : 1 })}
    >
      <View
        style={{
          aspectRatio: 2 / 3,
          borderRadius: 8,
          borderWidth: 1,
          borderStyle: hot ? 'dashed' : 'solid',
          borderColor: hot ? t.primary : t.border,
          backgroundColor: hot ? mixSolid(t.primary, t.surface, 0.16) : t.elevated,
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        }}
      >
        <View style={{ position: 'absolute', top: 8, left: 8 }}>
          <Folder size={14} color={t.textMuted} />
        </View>
        <View
          style={{ width: '100%', height: '72%', alignItems: 'center', justifyContent: 'center' }}
        >
          <Fan covers={fan} />
        </View>
        {hot ? (
          <Text
            style={{
              position: 'absolute',
              bottom: 8,
              fontFamily: fonts.mono.regular,
              fontSize: 9,
              letterSpacing: 0.7,
              color: t.primary,
            }}
          >
            DROP TO MOVE HERE
          </Text>
        ) : null}
      </View>
      <Text
        numberOfLines={1}
        style={{
          marginTop: 6,
          fontFamily: fonts.sans.semibold,
          fontSize: 13.5,
          color: t.text,
        }}
      >
        {group.name}
      </Text>
      <Text
        numberOfLines={1}
        style={{ fontFamily: fonts.mono.regular, fontSize: 11, color: t.textMuted }}
      >
        {subline}
      </Text>
    </Pressable>
  );
}

/** Folder row in the list view (mock list group `Row`). */
export function GroupListRow({ group, subline, onPress, onLongPress }: Omit<Props, 'fan' | 'hot'>) {
  const t = useTokens();
  return (
    <LibraryRowShell
      testID={`group-row-${group.id}`}
      label={`Group ${group.name}, ${subline}`}
      onPress={onPress}
      onLongPress={onLongPress}
      leading={
        <View
          style={{
            flex: 1,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: t.border,
            backgroundColor: t.elevated,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Folder size={16} color={t.textMuted} />
        </View>
      }
    >
      <Text
        numberOfLines={1}
        style={{ fontFamily: fonts.sans.semibold, fontSize: 15, color: t.text }}
      >
        {group.name}
      </Text>
      <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted }}>
        {`Group · ${subline}`}
      </Text>
    </LibraryRowShell>
  );
}

/** Two covers, overlapped and tilted, for a strip tile (mock `GroupTile` fan). */
function MiniFan({ covers }: { covers: FanCover[] }) {
  const t = useTokens();
  const { state } = useAuth();
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';
  const withCover = covers.filter((c) => c.coverUrl).slice(0, 2);
  const list = withCover.length > 0 ? withCover : covers.slice(0, 2);
  if (list.length === 0) {
    return (
      <View
        style={{
          width: 34,
          height: 50,
          borderRadius: 6,
          borderWidth: 1,
          borderStyle: 'dashed',
          borderColor: t.border,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Folder size={16} color={t.textMuted} />
      </View>
    );
  }
  return (
    <View style={{ width: 44, height: 50 }}>
      {list.map((c, i) => (
        <View
          key={c.id}
          style={{
            position: 'absolute',
            top: 0,
            left: i * 11,
            width: 33,
            height: 50,
            zIndex: 2 - i,
            transform: [{ rotate: i === 0 ? '-6deg' : '5deg' }],
          }}
        >
          <Cover
            uri={resolveAssetUri(serverUrl, c.coverUrl)}
            type={c.contentType}
            title={c.title}
            size="sm"
            radius={5}
          />
        </View>
      ))}
    </View>
  );
}

/**
 * Compact group tile for the phone's horizontal "Groups" strip (usability
 * pass 2026-11-22): 2-cover mini fan, name, counts, and a visible group menu
 * button beside the tap target (a sibling, not nested). Long-press stays as a
 * shortcut. testID `group-row-${id}` (kept for the Maestro flows), the menu
 * button `group-menu-${id}`.
 */
export function GroupStripTile({
  group,
  fan,
  subline,
  onPress,
  onMenu,
  width = 216,
  delayLongPress,
}: {
  group: GroupNode;
  fan: FanCover[];
  subline: string;
  onPress: () => void;
  /**
   * Group actions; omitted for members (the group routes are admin-only). It
   * receives the press event, so a tablet can open its context menu there.
   */
  onMenu?: ((e: GestureResponderEvent) => void) | undefined;
  /** Tile width: 216 on phones, 244 on tablets. */
  width?: number | undefined;
  delayLongPress?: number | undefined;
}) {
  const t = useTokens();
  const android = useKitPlatform() === 'android';
  const MenuIcon = android ? MoreVertical : MoreHorizontal;
  return (
    <View style={{ width }}>
      <Pressable
        testID={`group-row-${group.id}`}
        accessibilityRole="button"
        accessibilityLabel={`Open group ${group.name}, ${subline}`}
        onPress={onPress}
        onLongPress={onMenu}
        delayLongPress={delayLongPress}
        style={({ pressed }) => ({
          height: 72,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          paddingLeft: 12,
          paddingRight: onMenu ? 48 : 12,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: t.border,
          backgroundColor: pressed ? t.hover : t.elevated,
        })}
      >
        <MiniFan covers={fan} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Folder size={14} color={t.textMuted} />
            <Text
              numberOfLines={1}
              style={{
                flexShrink: 1,
                fontFamily: fonts.sans.semibold,
                fontSize: 14.5,
                color: t.text,
              }}
            >
              {group.name}
            </Text>
          </View>
          <Text
            numberOfLines={1}
            style={{
              marginTop: 2,
              fontFamily: fonts.mono.regular,
              fontSize: 11.5,
              color: t.textMuted,
            }}
          >
            {subline}
          </Text>
        </View>
      </Pressable>
      {onMenu ? (
        <Pressable
          testID={`group-menu-${group.id}`}
          accessibilityRole="button"
          accessibilityLabel={`Actions for group ${group.name}`}
          onPress={onMenu}
          style={({ pressed }) => ({
            position: 'absolute',
            right: 4,
            top: 14,
            width: 44,
            height: 44,
            borderRadius: 22,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: pressed ? t.hover : TRANSPARENT,
          })}
        >
          <MenuIcon size={18} color={t.textMuted} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** "Groups N" strip of compact tiles above the grid / list (phone). */
export function GroupStrip({
  count,
  gutter,
  children,
}: {
  count: number;
  gutter: number;
  children: ReactNode;
}) {
  const t = useTokens();
  return (
    <View testID="library-group-strip" style={{ marginBottom: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 }}>
        <Eyebrow>Groups</Eyebrow>
        <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11, color: t.textMuted }}>
          {String(count)}
        </Text>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -gutter }}
        contentContainerStyle={{ gap: 10, paddingHorizontal: gutter, paddingBottom: 4 }}
      >
        {children}
      </ScrollView>
    </View>
  );
}
