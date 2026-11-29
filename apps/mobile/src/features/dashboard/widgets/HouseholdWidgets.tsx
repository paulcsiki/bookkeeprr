import { useState } from 'react';
import { Text, View } from 'react-native';
import { Download, Plus, Trophy, Users } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { Avatar, Cover, EmptyState, SeeAll, Segmented } from '@/components/kit';
import { useAuth } from '@/auth/AuthContext';
import { resolveAssetUri } from '@/api/asset';
import type { DashboardRange } from '@/api/hooks/useDashboard';
import type { DashboardResponse } from '@/api/schemas';
import { PERIOD_NOTE, feedVerb, minsLabel, relativeAgo } from '../model';
import { CardNote } from './parts';
import { WidgetCard } from './panel';

type Metric = 'time' | 'books' | 'streak';
const METRICS = [
  { value: 'time' as const, label: 'Time' },
  { value: 'books' as const, label: 'Books' },
  { value: 'streak' as const, label: 'Streak' },
];

function metricValue(metric: Metric, v: number): string {
  return metric === 'time' ? minsLabel(v) : metric === 'books' ? String(v) : `${v}d`;
}

/**
 * Household leaderboard (mock `LeaderW`): Time / Books / Streak ranking of
 * every member for the period. Names are the server's public member names
 * (display name or "Member N"); other members' emails never reach the client.
 * Rows are not tappable: Profile shows only your own profile. Solo servers get
 * "Just you so far" (admins: Invite members).
 */
export function LeaderboardWidget({
  leaderboard,
  memberCount,
  period,
  youId,
  isAdmin,
  onInvite,
}: {
  leaderboard: DashboardResponse['leaderboard'];
  memberCount: number;
  period: DashboardRange;
  youId: number | null;
  isAdmin: boolean;
  onInvite: () => void;
}) {
  const t = useTokens();
  const { state } = useAuth();
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';
  const [metric, setMetric] = useState<Metric>('time');
  const solo = memberCount < 2;
  const rows = leaderboard[metric];
  const top = Math.max(1, ...rows.map((r) => r.value));
  const medal = [t.rankGold, t.rankSilver, t.rankBronze];
  return (
    <WidgetCard
      testID="home-widget-leaderboard"
      icon={Trophy}
      iconColor={t.rankGold}
      title="Household"
      sub={PERIOD_NOTE[period]}
    >
      {solo ? (
        <EmptyState
          testID="home-household-solo"
          icon={Users}
          title="Just you so far"
          body="Invite people to your server to compare reading time, books and streaks."
          actionLabel={isAdmin ? 'Invite members' : undefined}
          onAction={isAdmin ? onInvite : undefined}
          actionTestID="home-household-invite"
        />
      ) : (
        <>
          <Segmented
            testID="home-leader-metric"
            size="sm"
            label="Leaderboard metric"
            value={metric}
            onChange={setMetric}
            options={METRICS}
          />
          <View style={{ marginTop: 12 }}>
            {rows.map((r, i) => {
              const you = r.userId === youId;
              const active = r.value > 0;
              return (
                <View
                  key={r.userId}
                  testID={`leaderboard-row-${r.userId}`}
                  style={{
                    minHeight: 52,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    borderRadius: 12,
                    paddingHorizontal: 8,
                    backgroundColor: you ? t.elevated : undefined,
                    opacity: active ? 1 : 0.6,
                  }}
                >
                  <Text
                    style={{
                      width: 20,
                      textAlign: 'center',
                      fontFamily: fonts.mono.medium,
                      fontSize: 13,
                      color: active ? (medal[i] ?? t.textMuted) : t.textMuted,
                    }}
                  >
                    {i + 1}
                  </Text>
                  <Avatar
                    size={30}
                    name={r.displayName}
                    email=""
                    avatarUrl={resolveAssetUri(serverUrl, r.avatarUrl)}
                  />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text
                        numberOfLines={1}
                        style={{
                          flexShrink: 1,
                          fontFamily: fonts.sans.medium,
                          fontSize: 14.5,
                          color: t.text,
                        }}
                      >
                        {r.displayName}
                      </Text>
                      {you ? (
                        <View
                          testID="leaderboard-you"
                          style={{
                            borderRadius: 999,
                            backgroundColor: t.primary,
                            paddingHorizontal: 6,
                            paddingVertical: 1,
                          }}
                        >
                          <Text
                            style={{
                              fontFamily: fonts.mono.medium,
                              fontSize: 9.5,
                              letterSpacing: 0.5,
                              color: t.primaryFg,
                            }}
                          >
                            YOU
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <View
                      style={{
                        marginTop: 4,
                        height: 4,
                        borderRadius: 999,
                        overflow: 'hidden',
                        backgroundColor: t.elevated2,
                      }}
                    >
                      <View
                        style={{
                          height: 4,
                          borderRadius: 999,
                          width: `${(r.value / top) * 100}%`,
                          backgroundColor: you ? t.primary : t.textMuted,
                        }}
                      />
                    </View>
                  </View>
                  <Text
                    style={{
                      width: 64,
                      textAlign: 'right',
                      fontFamily: fonts.mono.regular,
                      fontSize: 13,
                      color: t.text,
                    }}
                  >
                    {active ? metricValue(metric, r.value) : '-'}
                  </Text>
                </View>
              );
            })}
          </View>
        </>
      )}
    </WidgetCard>
  );
}

/**
 * Household activity (mock `FeedW`): the latest events, newest first. Your
 * own events read "You"; system events (imports, grabs) get a bot tile and a
 * capitalised verb.
 */
export function FeedWidget({
  feed,
  youId,
  onSeeAll,
  now = Date.now(),
}: {
  feed: DashboardResponse['feed'];
  youId: number | null;
  onSeeAll: () => void;
  now?: number;
}) {
  const t = useTokens();
  const { state } = useAuth();
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';
  return (
    <WidgetCard
      testID="home-widget-feed"
      icon={Users}
      title="Household activity"
      action={feed.length ? <SeeAll testID="home-feed-see-all" onPress={onSeeAll} /> : undefined}
    >
      {feed.length === 0 ? (
        <CardNote>When you read, finish or add titles, it shows up here.</CardNote>
      ) : (
        feed.slice(0, 5).map((f, i) => {
          const actor = f.actorName;
          const you = actor != null && f.actorId != null && f.actorId === youId;
          const verb = feedVerb(f.kind);
          const ago = relativeAgo(f.createdAt, now);
          return (
            <View
              key={f.id}
              testID={`home-feed-${f.id}`}
              style={{
                minHeight: 56,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingVertical: 8,
                borderTopWidth: i === 0 ? 0 : 1,
                borderTopColor: t.border,
              }}
            >
              {actor ? (
                <Avatar
                  size={30}
                  name={actor}
                  email=""
                  avatarUrl={resolveAssetUri(serverUrl, f.actorAvatarUrl)}
                />
              ) : (
                <View
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 15,
                    borderWidth: 1,
                    borderColor: t.border,
                    backgroundColor: t.elevated,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {f.kind === 'grabbed' ? (
                    <Download size={14} color={t.textMuted} />
                  ) : (
                    <Plus size={14} color={t.textMuted} />
                  )}
                </View>
              )}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text
                  style={{
                    fontFamily: fonts.sans.regular,
                    fontSize: 14,
                    lineHeight: 19,
                    color: t.text,
                  }}
                >
                  {actor ? (
                    <>
                      <Text style={{ fontFamily: fonts.sans.semibold }}>{you ? 'You' : actor}</Text>
                      {` ${verb} `}
                    </>
                  ) : (
                    `${verb.charAt(0).toUpperCase()}${verb.slice(1)} `
                  )}
                  <Text style={{ fontFamily: fonts.sans.medium }}>
                    {f.seriesTitle ?? 'a title'}
                  </Text>
                  {f.kind === 'moved' ? ' to a group' : ''}
                </Text>
                {ago ? (
                  <Text
                    style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted }}
                  >
                    {ago}
                  </Text>
                ) : null}
              </View>
              {f.seriesTitle ? (
                <View style={{ width: 32 }}>
                  <Cover
                    uri={resolveAssetUri(serverUrl, f.coverUrl)}
                    title={f.seriesTitle}
                    type={f.contentType ?? undefined}
                    size="sm"
                    radius={6}
                  />
                </View>
              ) : null}
            </View>
          );
        })
      )}
    </WidgetCard>
  );
}
