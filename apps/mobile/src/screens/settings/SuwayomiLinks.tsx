import { useState } from 'react';
import { Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { AlertTriangle, ArrowRight, Check, Link2Off, RefreshCw, Search } from 'lucide-react-native';
import {
  Badge,
  Button,
  Cover,
  EmptyState,
  Lead,
  OfflineBanner,
  Screen,
  Segmented,
  Skeleton,
  TypePill,
  toast,
} from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { useAuth } from '@/auth/AuthContext';
import { resolveAssetUri } from '@/api/asset';
import { apiErrorMessage } from '@/api/error-message';
import {
  granularityAsk,
  isStaleProposal,
  useSuwayomiLinkActions,
  useSuwayomiLinks,
  useSuwayomiSettings,
  useSuwayomiUnlinked,
} from '@/api/hooks/useSuwayomi';
import type { SuwayomiLinkItem, SuwayomiUnlinkedSeries } from '@/api/schemas/suwayomi';
import { AdminGate, agoLabel } from '@/features/settings/sources/common';
import {
  GranularitySheet,
  type GranularityChoice,
} from '@/features/settings/suwayomi/GranularitySheet';
import { LinkSheet, type LinkTarget } from '@/features/settings/suwayomi/LinkSheet';
import {
  confidentLinks,
  kitType,
  scorePercent,
  CONFIDENT_SCORE,
} from '@/features/settings/suwayomi/model';
import { SettingsQueryState } from '@/features/settings/SettingsQueryState';
import { useIsOnline, useOnlineGate } from '@/features/system/online';

type Tab = 'review' | 'linked' | 'none';

function SeriesHead({
  title,
  type,
  coverUrl,
}: {
  title: string;
  type: string;
  coverUrl: string | null;
}) {
  const t = useTokens();
  const { state } = useAuth();
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : '';
  const kit = kitType(type);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ width: 40, height: 56 }}>
        <Cover
          uri={resolveAssetUri(serverUrl, coverUrl)}
          title={title}
          type={kit}
          radius={6}
          testID="link-cover"
        />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <Text numberOfLines={2} style={[text.rowLabel, { color: t.text }]}>
          {title}
        </Text>
        <View style={{ flexDirection: 'row' }}>
          <TypePill type={kit} size="xs" />
        </View>
      </View>
    </View>
  );
}

function Matched({
  source,
  title,
  chapters,
  broken,
}: {
  source: string;
  title: string;
  chapters: number | null;
  broken?: boolean;
}) {
  const t = useTokens();
  const Icon = broken ? Link2Off : ArrowRight;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        padding: 10,
        borderRadius: 12,
        backgroundColor: t.elevated,
        opacity: broken ? 0.7 : 1,
      }}
    >
      <Icon size={16} color={broken ? t.err : t.textMuted} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text
          style={{
            fontFamily: fonts.mono.regular,
            fontSize: 10.5,
            letterSpacing: 0.4,
            textTransform: 'uppercase',
            color: t.textMuted,
          }}
        >
          {source}
        </Text>
        <Text numberOfLines={2} style={[text.body, { fontSize: 14, color: t.text }]}>
          {title}
        </Text>
        <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11, color: t.textMuted }}>
          {chapters === null ? 'Chapters unknown' : `${chapters} chapters`}
        </Text>
      </View>
    </View>
  );
}

/** Settings > Download clients > Suwayomi links: check and fix which source title each series uses. */
export default function SuwayomiLinks() {
  const t = useTokens();
  const navigation = useNavigation();
  const online = useIsOnline();
  const { gate, disabledProps } = useOnlineGate();
  const actions = useSuwayomiLinkActions();
  const settings = useSuwayomiSettings();
  const configured = settings.data?.enabled === true && settings.data.baseUrl !== '';
  const proposed = useSuwayomiLinks('proposed', configured);
  const broken = useSuwayomiLinks('broken', configured);
  const confirmed = useSuwayomiLinks('confirmed', configured);
  const unlinked = useSuwayomiUnlinked(configured);

  const [tab, setTab] = useState<Tab>('review');
  const [busy, setBusy] = useState<number | 'bulk' | null>(null);
  const [waiting, setWaiting] = useState<Set<number>>(new Set());
  const [pick, setPick] = useState<LinkTarget | null>(null);
  const [ask, setAsk] = useState<{ link: SuwayomiLinkItem; owned: number } | null>(null);

  const review = [...(proposed.data ?? []), ...(broken.data ?? [])];
  const linked = confirmed.data ?? [];
  const none = unlinked.data ?? [];
  const confident = confidentLinks(proposed.data ?? []);
  const locked = busy !== null;
  const count = (n: number, q: { isError: boolean; data?: unknown }) =>
    q.isError || q.data === undefined ? '' : ` ${n}`;

  async function confirm(link: SuwayomiLinkItem, choice?: GranularityChoice) {
    setBusy(link.seriesId);
    try {
      await actions.confirm(link.seriesId, { mangaId: link.mangaId, ...choice });
      toast({ message: `Linked ${link.series.title}`, tone: 'ok' });
    } catch (e) {
      const needs = granularityAsk(e);
      if (needs) setAsk({ link, owned: needs.ownedVolumeFiles });
      else if (isStaleProposal(e)) toast({ message: 'This proposal changed, refreshed the list.' });
      else toast({ message: apiErrorMessage(e, 'Could not confirm the link.'), tone: 'err' });
    } finally {
      setBusy(null);
    }
  }
  async function simple(
    link: { seriesId: number; title: string },
    run: () => Promise<unknown>,
    ok: string,
  ) {
    setBusy(link.seriesId);
    try {
      await run();
      toast({ message: ok });
    } catch (e) {
      toast({ message: apiErrorMessage(e, 'Something went wrong.'), tone: 'err' });
    } finally {
      setBusy(null);
    }
  }
  async function confirmConfident() {
    setBusy('bulk');
    let ok = 0;
    let failed = 0;
    for (const l of confident) {
      try {
        await actions.confirm(l.seriesId, { mangaId: l.mangaId });
        ok += 1;
      } catch {
        failed += 1;
      }
    }
    setBusy(null);
    if (ok > 0) toast({ message: `Linked ${ok} series`, tone: 'ok' });
    if (failed > 0) {
      toast({ message: `${failed} could not be confirmed; they stay in the list`, tone: 'err' });
    }
  }
  async function tryAgain(link: SuwayomiLinkItem) {
    setBusy(link.seriesId);
    let jobId: number;
    try {
      jobId = await actions.propose(link.seriesId);
    } catch (e) {
      toast({ message: apiErrorMessage(e, 'Could not start a new search.'), tone: 'err' });
      setBusy(null);
      return;
    }
    setWaiting((w) => new Set(w).add(link.seriesId));
    setBusy(null);
    try {
      const r = await actions.waitForJob(jobId);
      if (r.outcome === 'failed') {
        toast({
          message: r.error ? `Match search failed: ${r.error}` : 'Match search failed',
          tone: 'err',
        });
      } else if (r.outcome === 'timeout') {
        toast({ message: 'Still looking for a match. Check back shortly.' });
      }
    } catch {
      toast({ message: 'Could not check the match search.', tone: 'err' });
    }
    actions.refreshAll();
    setWaiting((w) => {
      const n = new Set(w);
      n.delete(link.seriesId);
      return n;
    });
  }

  const actionsRow = (children: React.ReactNode) => (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
      {children}
    </View>
  );
  const card = (key: string | number, testID: string, children: React.ReactNode) => (
    <View
      key={key}
      testID={testID}
      style={{
        gap: 10,
        padding: 14,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: t.border,
        backgroundColor: t.surface,
      }}
    >
      {children}
    </View>
  );

  const reviewCard = (l: SuwayomiLinkItem) => {
    const isBroken = l.status === 'broken';
    const pct = scorePercent(l.score);
    const waitingNow = waiting.has(l.seriesId);
    return card(
      l.id,
      `link-card-${l.seriesId}`,
      <>
        <SeriesHead
          title={l.series.title}
          type={l.series.contentType}
          coverUrl={l.series.coverUrl}
        />
        <Matched
          source={l.sourceName}
          title={l.mangaTitle}
          chapters={l.chapterCount}
          broken={isBroken}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {isBroken ? (
            <Badge tone="err">Broken</Badge>
          ) : pct !== null ? (
            <Badge
              testID={`link-score-${l.seriesId}`}
              tone={(l.score ?? 0) >= CONFIDENT_SCORE ? 'ok' : 'warn'}
            >
              {`${pct}% match`}
            </Badge>
          ) : null}
          <Text style={[text.rowSub, { flex: 1, color: t.textMuted }]}>
            {isBroken
              ? (l.brokenReason ?? l.matchReason ?? 'New chapters stopped arriving.')
              : (l.matchReason ?? '')}
          </Text>
        </View>
        {waitingNow ? (
          <Text testID={`link-waiting-${l.seriesId}`} style={[text.rowSub, { color: t.textMuted }]}>
            Looking for a match
          </Text>
        ) : null}
        {actionsRow(
          isBroken ? (
            <>
              <Button
                testID={`link-relink-${l.seriesId}`}
                label="Re-link"
                size="sm"
                disabled={locked || waitingNow || disabledProps.disabled}
                onPress={() =>
                  setPick({ seriesId: l.seriesId, title: l.series.title, sourceId: l.sourceId })
                }
              />
              <Button
                testID={`link-retry-${l.seriesId}`}
                label="Try again"
                icon={RefreshCw}
                variant="secondary"
                size="sm"
                disabled={locked || waitingNow || disabledProps.disabled}
                onPress={gate(() => void tryAgain(l))}
              />
            </>
          ) : (
            <>
              <Button
                testID={`link-confirm-${l.seriesId}`}
                label="Confirm"
                size="sm"
                loading={busy === l.seriesId}
                disabled={locked || disabledProps.disabled}
                onPress={gate(() => void confirm(l))}
              />
              <Button
                testID={`link-change-${l.seriesId}`}
                label="Change"
                variant="secondary"
                size="sm"
                disabled={locked || disabledProps.disabled}
                onPress={() =>
                  setPick({ seriesId: l.seriesId, title: l.series.title, sourceId: l.sourceId })
                }
              />
              <View style={{ flex: 1 }} />
              <Button
                testID={`link-reject-${l.seriesId}`}
                label="Reject"
                variant="ghost"
                size="sm"
                disabled={locked || disabledProps.disabled}
                onPress={gate(
                  () =>
                    void simple(
                      { seriesId: l.seriesId, title: l.series.title },
                      () => actions.reject(l.seriesId),
                      `Suggestion rejected for ${l.series.title}`,
                    ),
                )}
              />
            </>
          ),
        )}
      </>,
    );
  };

  const linkedCard = (l: SuwayomiLinkItem) =>
    card(
      l.id,
      `link-card-${l.seriesId}`,
      <>
        <SeriesHead
          title={l.series.title}
          type={l.series.contentType}
          coverUrl={l.series.coverUrl}
        />
        <Matched source={l.sourceName} title={l.mangaTitle} chapters={l.chapterCount} />
        {actionsRow(
          <>
            {l.lastCheckedAt ? (
              <Text
                style={{
                  flex: 1,
                  fontFamily: fonts.mono.regular,
                  fontSize: 11.5,
                  color: t.textMuted,
                }}
              >
                {`synced ${agoLabel(l.lastCheckedAt)}`}
              </Text>
            ) : (
              <View style={{ flex: 1 }} />
            )}
            <Button
              testID={`link-unlink-${l.seriesId}`}
              label="Unlink"
              variant="secondary"
              size="sm"
              disabled={locked || disabledProps.disabled}
              onPress={gate(
                () =>
                  void simple(
                    { seriesId: l.seriesId, title: l.series.title },
                    () => actions.unlink(l.seriesId),
                    `Unlinked ${l.series.title}. Downloaded chapters are kept.`,
                  ),
              )}
            />
          </>,
        )}
      </>,
    );

  const noneCard = (s: SuwayomiUnlinkedSeries) =>
    card(
      s.id,
      `link-card-${s.id}`,
      <>
        <SeriesHead title={s.title} type={s.contentType} coverUrl={s.coverUrl} />
        <Text style={[text.rowSub, { color: t.textMuted }]}>
          {s.rejected
            ? 'You rejected the suggestion. No new ones follow.'
            : 'No Suwayomi source picked. Chapters only come from indexers.'}
        </Text>
        {actionsRow(
          <Button
            testID={`link-find-${s.id}`}
            label="Find a match"
            icon={Search}
            size="sm"
            disabled={locked || disabledProps.disabled}
            onPress={() => setPick({ seriesId: s.id, title: s.title })}
          />,
        )}
      </>,
    );

  const empty = (id: string, title: string, body: string) => (
    <View testID={id} style={{ alignItems: 'center', paddingVertical: 40, gap: 6 }}>
      <Check size={32} color={t.textMuted} />
      <Text style={[text.cardTitle, { fontSize: 15, color: t.text }]}>{title}</Text>
      <Text style={[text.rowSub, { textAlign: 'center', color: t.textMuted }]}>{body}</Text>
    </View>
  );

  const loading = settings.isLoading || (configured && (proposed.isLoading || broken.isLoading));
  const failed = settings.isError || (configured && (proposed.isError || broken.isError));
  return (
    <Screen
      testID="screen-suwayomi-links"
      title="Suwayomi links"
      back={{ label: 'Download clients', onPress: () => navigation.goBack() }}
      banner={online ? undefined : <OfflineBanner message="Links open again when you reconnect." />}
    >
      <AdminGate what="Suwayomi links" testID="suwayomi-links-readonly-note">
        <View style={{ gap: 16 }}>
          <Lead>
            Each series is matched to a title on a Suwayomi source before chapters download. Nothing
            downloads for a series until you decide.
          </Lead>
          <SettingsQueryState
            testID="links"
            online={online}
            isLoading={loading}
            isError={failed}
            hasData={settings.data !== undefined && (!configured || proposed.data !== undefined)}
            onRetry={() => {
              void settings.refetch();
              void proposed.refetch();
              void broken.refetch();
            }}
            errorTitle="Couldn't load the links"
            skeletonHeight={200}
          >
            {!configured ? (
              <EmptyState
                layout="screen"
                variant="muted"
                icon={AlertTriangle}
                title="Set up Suwayomi first"
                body="Connect a Suwayomi server before reviewing links."
                actionLabel="Open Download clients"
                onAction={() => navigation.goBack()}
                actionTestID="links-setup"
                testID="links-not-configured"
              />
            ) : (
              <>
                <Segmented<Tab>
                  testID="links-tabs"
                  label="Links"
                  size="sm"
                  value={tab}
                  onChange={setTab}
                  options={[
                    { value: 'review', label: `Review ${review.length}` },
                    { value: 'linked', label: `Linked${count(linked.length, confirmed)}` },
                    { value: 'none', label: `Not linked${count(none.length, unlinked)}` },
                  ]}
                />
                {tab === 'review' && confident.length > 0 ? (
                  <Button
                    testID="links-confirm-confident"
                    label={`Confirm ${confident.length} at 90% or more`}
                    icon={Check}
                    size="lg"
                    loading={busy === 'bulk'}
                    disabled={locked || disabledProps.disabled}
                    onPress={gate(() => void confirmConfident())}
                  />
                ) : null}
                <View style={{ gap: 12 }}>
                  {tab === 'review' ? (
                    review.length === 0 ? (
                      empty(
                        'links-empty-review',
                        'All links look good',
                        'New suggestions show up here after series are added.',
                      )
                    ) : (
                      review.map(reviewCard)
                    )
                  ) : tab === 'linked' ? (
                    confirmed.isLoading ? (
                      <Skeleton variant="card" height={140} />
                    ) : confirmed.isError ? (
                      <Text style={[text.rowSub, { color: t.err }]}>
                        Could not load linked series.
                      </Text>
                    ) : linked.length === 0 ? (
                      empty(
                        'links-empty-linked',
                        'Nothing linked yet',
                        'Confirmed links show up here.',
                      )
                    ) : (
                      linked.map(linkedCard)
                    )
                  ) : unlinked.isLoading ? (
                    <Skeleton variant="card" height={140} />
                  ) : unlinked.isError ? (
                    <Text style={[text.rowSub, { color: t.err }]}>
                      Could not load series without a link.
                    </Text>
                  ) : none.length === 0 ? (
                    empty('links-empty-none', 'Every manga and comic is linked', 'Nice.')
                  ) : (
                    none.map(noneCard)
                  )}
                </View>
              </>
            )}
          </SettingsQueryState>
        </View>
      </AdminGate>

      <LinkSheet
        target={pick}
        onClose={() => setPick(null)}
        onLinked={(title) => {
          setPick(null);
          toast({ message: `Linked ${title}`, tone: 'ok' });
        }}
      />
      <GranularitySheet
        open={ask !== null}
        ownedVolumeFiles={ask?.owned ?? 0}
        onChoose={(c) => {
          const a = ask;
          setAsk(null);
          if (a) void confirm(a.link, c);
        }}
        onCancel={() => setAsk(null)}
      />
    </Screen>
  );
}
