import { Pressable, ScrollView, Text, View } from 'react-native';
import { CalendarDays } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { Cover, SeeAll, TypePill, typeColor } from '@/components/kit';
import { useAuth } from '@/auth/AuthContext';
import { resolveAssetUri } from '@/api/asset';
import type { DashboardResponse } from '@/api/schemas';
import { relativeAgo } from '../model';
import { CardNote, Swatch } from './parts';
import { WidgetCard, useWidgetPanel } from './panel';

/**
 * Upcoming releases (mock `ReleasesW`): the next few announced volumes for
 * monitored series. A soon release gets a solid primary date pill. The
 * "Calendar" link opens the release calendar; a row opens its series.
 */
export function ReleasesWidget({
  releases,
  onCalendar,
  onOpenSeries,
  calendarDisabled,
}: {
  releases: DashboardResponse['releases'];
  onCalendar: () => void;
  onOpenSeries: (seriesId: number) => void;
  calendarDisabled?: boolean | undefined;
}) {
  const t = useTokens();
  const { state } = useAuth();
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';
  return (
    <WidgetCard
      testID="home-widget-releases"
      icon={CalendarDays}
      title="Upcoming releases"
      action={
        <View
          accessibilityState={{ disabled: !!calendarDisabled }}
          style={{ opacity: calendarDisabled ? 0.45 : 1 }}
        >
          <SeeAll testID="home-calendar" label="Calendar" onPress={onCalendar} />
        </View>
      }
    >
      {releases.length === 0 ? (
        <CardNote>Nothing announced for the series you monitor.</CardNote>
      ) : (
        releases.slice(0, 4).map((r, i) => (
          <Pressable
            key={r.volumeId}
            testID={`home-release-${r.volumeId}`}
            accessibilityRole="button"
            accessibilityLabel={`${r.title} ${r.detail}, ${r.whenLabel}`}
            onPress={() => onOpenSeries(r.seriesId)}
            style={({ pressed }) => ({
              minHeight: 60,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              paddingVertical: 8,
              borderTopWidth: i === 0 ? 0 : 1,
              borderTopColor: t.border,
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <View style={{ width: 32 }}>
              <Cover
                uri={resolveAssetUri(serverUrl, r.coverUrl)}
                title={r.title}
                type={r.contentType}
                size="sm"
                radius={6}
              />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text
                numberOfLines={1}
                style={{ fontFamily: fonts.sans.medium, fontSize: 14.5, color: t.text }}
              >
                {r.title}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Swatch color={typeColor(t, r.contentType)} size={8} round />
                <Text
                  numberOfLines={1}
                  style={{
                    flexShrink: 1,
                    fontFamily: fonts.mono.regular,
                    fontSize: 12,
                    color: t.textMuted,
                  }}
                >
                  {r.detail}
                </Text>
              </View>
            </View>
            <View
              style={{
                borderRadius: 999,
                paddingHorizontal: 8,
                paddingVertical: 4,
                backgroundColor: r.soon ? t.primary : t.elevated2,
              }}
            >
              <Text
                style={{
                  fontFamily: fonts.mono.medium,
                  fontSize: 11,
                  color: r.soon ? t.primaryFg : t.text,
                }}
              >
                {r.whenLabel}
              </Text>
            </View>
          </Pressable>
        ))
      )}
    </WidgetCard>
  );
}

/**
 * Recently added (mock `RecentW`): a rail of the newest series with a type
 * pill and "added 2d ago". See all opens the Library sorted by date added.
 */
export function RecentWidget({
  recent,
  onOpenSeries,
  onSeeAll,
  now = Date.now(),
}: {
  recent: DashboardResponse['recent'];
  onOpenSeries: (seriesId: number) => void;
  onSeeAll: () => void;
  now?: number;
}) {
  const t = useTokens();
  const tablet = useWidgetPanel().tablet;
  const { state } = useAuth();
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';
  return (
    <View testID="home-widget-recent" accessibilityLabel="Recently added">
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 2 }}>
        <Text
          accessibilityRole="header"
          style={{
            flex: 1,
            fontFamily: fonts.sans.semibold,
            fontSize: tablet ? 17 : 15.5,
            color: t.text,
          }}
        >
          Recently added
        </Text>
        <SeeAll testID="home-recent-see-all" onPress={onSeeAll} />
      </View>
      {recent.length === 0 ? (
        <CardNote>New titles appear here as they are added.</CardNote>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={tablet ? { marginTop: 8 } : { marginHorizontal: -20, marginTop: 4 }}
          contentContainerStyle={
            tablet
              ? { gap: 16, paddingBottom: 4 }
              : { gap: 12, paddingHorizontal: 20, paddingBottom: 4 }
          }
        >
          {recent.map((r) => {
            const added = relativeAgo(r.addedAt, now);
            return (
              <Pressable
                key={r.seriesId}
                testID={`home-recent-${r.seriesId}`}
                accessibilityRole="button"
                accessibilityLabel={r.title}
                onPress={() => onOpenSeries(r.seriesId)}
                style={({ pressed }) => ({ width: tablet ? 132 : 104, opacity: pressed ? 0.8 : 1 })}
              >
                <Cover
                  uri={resolveAssetUri(serverUrl, r.coverUrl)}
                  title={r.title}
                  type={r.contentType}
                >
                  <View style={{ position: 'absolute', top: 6, left: 6 }}>
                    <TypePill type={r.contentType} size="xs" />
                  </View>
                </Cover>
                <Text
                  numberOfLines={1}
                  style={{
                    marginTop: 6,
                    fontFamily: fonts.sans.medium,
                    fontSize: 13.5,
                    color: t.text,
                  }}
                >
                  {r.title}
                </Text>
                <Text
                  numberOfLines={1}
                  style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted }}
                >
                  {added ? `added ${added}` : (r.author ?? '')}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}
