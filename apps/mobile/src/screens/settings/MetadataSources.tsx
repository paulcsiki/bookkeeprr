import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { ChevronDown } from 'lucide-react-native';
import {
  Badge,
  Card,
  Lead,
  ListGroup,
  OfflineBanner,
  SaveBar,
  Screen,
  SecretField,
  TestButton,
  TextField,
  Toggle,
  toast,
  type TestStatus,
} from '@/components/kit';
import { TRANSPARENT } from '@/theme/color';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { apiErrorMessage } from '@/api/error-message';
import {
  useDiscover,
  useFlaresolverr,
  useKeySetting,
  useSaveDiscover,
  useSaveFlaresolverr,
  useSaveKeySetting,
  useSaveSearchProviders,
  useSearchProviders,
  useTestFlaresolverr,
  useTestKey,
} from '@/api/hooks';
import { SECRET_MASK, type SearchProviders } from '@/api/schemas';
import type { DiscoverSettings } from '@/api/schemas/library';
import {
  META_SOURCES,
  attentionCount,
  isConfigurable,
  metaStatus,
  type MetaContext,
  type MetaId,
  type MetaSource,
  type SecretId,
} from '@/features/settings/sources/metadata';
import { AdminGate, Note, TypeDots } from '@/features/settings/sources/common';
import { SettingsQueryState } from '@/features/settings/SettingsQueryState';
import { useIsOnline, useOnlineGate } from '@/features/system/online';
import type { SettingsStackParamList } from '@/navigation/types';

type Trending = DiscoverSettings['trendingSource'];
type Draft = {
  providers: SearchProviders;
  /** Typed secrets; '' keeps the stored one. */
  secrets: Record<SecretId, string>;
  flare: string;
  trending: Trending;
};

const NO_SECRETS: Draft['secrets'] = { mal: '', comicvine: '', googlebooks: '', nyt: '' };

/** Where each keyed source stores its secret and how it is tested. */
const KEY_API: Record<SecretId, { path: string; field: 'apiKey' | 'clientId'; test?: string }> = {
  mal: { path: '/api/settings/mal', field: 'clientId', test: '/api/settings/mal/test' },
  comicvine: {
    path: '/api/settings/comicvine',
    field: 'apiKey',
    test: '/api/comicvine/test-connection',
  },
  googlebooks: { path: '/api/settings/googlebooks', field: 'apiKey' },
  nyt: { path: '/api/settings/nyt', field: 'apiKey', test: '/api/settings/nyt/test' },
};

function useKeys() {
  const mal = KEY_API.mal;
  const cv = KEY_API.comicvine;
  const gb = KEY_API.googlebooks;
  const nyt = KEY_API.nyt;
  const queries = {
    mal: useKeySetting(mal.path, mal.field),
    comicvine: useKeySetting(cv.path, cv.field),
    googlebooks: useKeySetting(gb.path, gb.field),
    nyt: useKeySetting(nyt.path, nyt.field),
  };
  const saves = {
    mal: useSaveKeySetting(mal.path, mal.path, mal.field),
    comicvine: useSaveKeySetting(cv.path, cv.path, cv.field),
    googlebooks: useSaveKeySetting(gb.path, gb.path, gb.field),
    nyt: useSaveKeySetting(nyt.path, nyt.path, nyt.field),
  };
  const tests = {
    mal: useTestKey(mal.test ?? '', mal.field),
    comicvine: useTestKey(cv.test ?? '', cv.field),
    nyt: useTestKey(nyt.test ?? '', nyt.field),
  };
  return { queries, saves, tests };
}

function SourceRow({
  src,
  ctx,
  open,
  last,
  onOpen,
  onToggle,
  secret,
  onSecret,
  test,
  onTest,
  disabled,
}: {
  src: MetaSource;
  ctx: MetaContext;
  open: boolean;
  last?: boolean;
  onOpen: () => void;
  onToggle: (on: boolean) => void;
  secret: string;
  onSecret: (v: string) => void;
  test: { status: TestStatus; message: string };
  onTest: () => void;
  disabled: boolean;
}) {
  const t = useTokens();
  const status = metaStatus(src, ctx);
  const configurable = isConfigurable(src);
  const on = src.toggle ? ctx.on[src.toggle] : true;
  return (
    <View style={{ borderBottomWidth: last ? 0 : 1, borderBottomColor: t.border }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Pressable
          testID={`meta-row-${src.id}`}
          accessibilityRole={configurable ? 'button' : undefined}
          accessibilityState={configurable ? { expanded: open } : undefined}
          disabled={!configurable}
          onPress={onOpen}
          style={({ pressed }) => ({
            flex: 1,
            minWidth: 0,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            paddingVertical: 10,
            paddingLeft: 14,
            backgroundColor: pressed ? t.hover : TRANSPARENT,
          })}
        >
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: 10,
              backgroundColor: t.elevated2,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ fontFamily: fonts.mono.medium, fontSize: 11, color: t.text }}>
              {src.initials}
            </Text>
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text numberOfLines={1} style={[text.rowLabel, { flexShrink: 1, color: t.text }]}>
                {src.name}
              </Text>
              <TypeDots types={src.types} />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Badge testID={`meta-status-${src.id}`} tone={status.tone}>
                {status.label}
              </Badge>
              {configurable ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                  <Text style={{ fontFamily: fonts.sans.medium, fontSize: 12.5, color: t.primary }}>
                    Configure
                  </Text>
                  <ChevronDown
                    size={14}
                    color={t.primary}
                    style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}
                  />
                </View>
              ) : null}
            </View>
          </View>
        </Pressable>
        {src.toggle ? (
          <View style={{ paddingHorizontal: 14 }}>
            <Toggle
              testID={`sp-${src.toggle}`}
              accessibilityLabel={`Use ${src.name}`}
              on={on}
              disabled={disabled}
              onChange={onToggle}
            />
          </View>
        ) : null}
      </View>
      {open ? (
        <View
          testID={`meta-panel-${src.id}`}
          style={{
            gap: 14,
            padding: 14,
            borderTopWidth: 1,
            borderTopColor: t.border,
            backgroundColor: t.sunken,
          }}
        >
          <Note>{src.help}</Note>
          {src.secret ? (
            <>
              <SecretField
                testID={`meta-key-${src.id}`}
                label={src.secret.label}
                stored={ctx.stored[src.id as SecretId]}
                value={secret}
                onChangeText={onSecret}
                hint={src.secret.how}
              />
              {KEY_API[src.id as SecretId].test ? (
                <TestButton
                  testID={`meta-test-${src.id}`}
                  label="Test"
                  status={test.status}
                  disabled={disabled}
                  onPress={onTest}
                  okMessage={`${src.name} answered`}
                  failMessage={test.message}
                />
              ) : null}
            </>
          ) : null}
          {src.flare ? <Note>Set the FlareSolverr URL below.</Note> : null}
        </View>
      ) : null}
    </View>
  );
}

const TRENDING: { value: Trending; title: string; desc: string; testID: string }[] = [
  {
    value: 'anilist',
    title: 'AniList trending',
    desc: "What's hot right now on AniList.",
    testID: 'discover-src-anilist',
  },
  {
    value: 'mal',
    title: 'MyAnimeList popularity',
    desc: "MyAnimeList's all-time popularity ranking.",
    testID: 'discover-src-mal',
  },
];

/** Settings > Metadata sources: every source, its key, FlareSolverr and the Discover trending list. */
export default function MetadataSources() {
  const t = useTokens();
  const navigation = useNavigation();
  const initial = useRoute<RouteProp<SettingsStackParamList, 'MetadataSources'>>().params?.provider;
  const online = useIsOnline();
  const { gate, disabledProps } = useOnlineGate();

  const providersQ = useSearchProviders();
  const flareQ = useFlaresolverr();
  const discoverQ = useDiscover();
  const keys = useKeys();
  const saveProviders = useSaveSearchProviders();
  const saveFlare = useSaveFlaresolverr();
  const saveDiscover = useSaveDiscover();
  const testFlare = useTestFlaresolverr();

  const queries = [providersQ, flareQ, discoverQ, ...Object.values(keys.queries)];
  const loaded = queries.every((q) => q.data !== undefined);
  const isLoading = queries.some((q) => q.isLoading);
  const isError = queries.some((q) => q.isError);

  const [base, setBase] = useState<Draft | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [open, setOpen] = useState<MetaId | null>(initial ?? null);
  const [tests, setTests] = useState<Partial<Record<MetaId | 'flare', TestStatus>>>({});
  const [testMsg, setTestMsg] = useState<Partial<Record<MetaId | 'flare', string>>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (initial) setOpen(initial);
  }, [initial]);

  // Seed once everything has loaded; later server changes only land while clean.
  useEffect(() => {
    if (!loaded) return;
    const fresh: Draft = {
      providers: providersQ.data!,
      secrets: NO_SECRETS,
      flare: flareQ.data!.url,
      trending: discoverQ.data!.trendingSource,
    };
    if (base === null || (draft && JSON.stringify(draft) === JSON.stringify(base))) {
      setBase(fresh);
      setDraft(fresh);
    }
  }, [loaded, providersQ.data, flareQ.data, discoverQ.data]);

  const dirty = base !== null && draft !== null && JSON.stringify(base) !== JSON.stringify(draft);
  const stored = {
    mal: keys.queries.mal.data?.clientId === SECRET_MASK,
    comicvine: keys.queries.comicvine.data?.apiKey === SECRET_MASK,
    googlebooks: keys.queries.googlebooks.data?.apiKey === SECRET_MASK,
    nyt: keys.queries.nyt.data?.apiKey === SECRET_MASK,
  };
  const ctx: MetaContext | null = draft
    ? {
        on: draft.providers,
        stored,
        flareSet: (base?.flare ?? '').trim() !== '',
      }
    : null;
  const attention = ctx ? attentionCount(ctx) : 0;

  const patch = (p: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...p } : d));
  const resetTest = (id: MetaId | 'flare') => setTests((x) => ({ ...x, [id]: 'idle' }));

  async function runTest(src: MetaSource) {
    const id = src.id as SecretId;
    const api = KEY_API[id];
    if (!api.test || !draft) return;
    setTests((x) => ({ ...x, [src.id]: 'busy' }));
    try {
      const r = await (
        keys.tests as Record<
          string,
          { mutateAsync: (v: string) => Promise<{ ok: boolean; error?: string | undefined }> }
        >
      )[id]!.mutateAsync(draft.secrets[id].trim());
      setTests((x) => ({ ...x, [src.id]: r.ok ? 'ok' : 'fail' }));
      setTestMsg((x) => ({ ...x, [src.id]: r.error ?? 'The test failed.' }));
    } catch (e) {
      setTests((x) => ({ ...x, [src.id]: 'fail' }));
      setTestMsg((x) => ({ ...x, [src.id]: apiErrorMessage(e, 'The test failed.') }));
    }
  }
  async function runFlareTest() {
    if (!draft) return;
    setTests((x) => ({ ...x, flare: 'busy' }));
    try {
      const url = draft.flare.trim();
      const r = await testFlare.mutateAsync(url ? { url } : {});
      setTests((x) => ({ ...x, flare: r.ok ? 'ok' : 'fail' }));
      setTestMsg((x) => ({ ...x, flare: r.error ?? 'The test failed.' }));
    } catch (e) {
      setTests((x) => ({ ...x, flare: 'fail' }));
      setTestMsg((x) => ({ ...x, flare: apiErrorMessage(e, 'The test failed.') }));
    }
  }

  /** Writes what changed, one endpoint at a time; a failure keeps the rest of the edits. */
  async function save() {
    if (!base || !draft) return;
    let saved = base;
    let rest = draft;
    setSaving(true);
    try {
      const steps: {
        label: string;
        changed: boolean;
        run: () => Promise<unknown>;
        apply: () => void;
      }[] = [
        {
          label: 'Search providers',
          changed: JSON.stringify(draft.providers) !== JSON.stringify(base.providers),
          run: () => saveProviders.mutateAsync(draft.providers),
          apply: () => (saved = { ...saved, providers: draft.providers }),
        },
        ...(['comicvine', 'googlebooks', 'mal', 'nyt'] as SecretId[]).map((id) => ({
          label: META_SOURCES.find((s) => s.id === id)!.name,
          changed: draft.secrets[id].trim() !== '',
          run: () => keys.saves[id].mutateAsync(draft.secrets[id].trim()),
          apply: () => (rest = { ...rest, secrets: { ...rest.secrets, [id]: '' } }),
        })),
        {
          label: 'FlareSolverr',
          changed: draft.flare !== base.flare,
          run: () => saveFlare.mutateAsync({ url: draft.flare.trim() }),
          apply: () => (saved = { ...saved, flare: draft.flare }),
        },
        {
          label: 'Discover trending',
          changed: draft.trending !== base.trending,
          run: () => saveDiscover.mutateAsync({ trendingSource: draft.trending }),
          apply: () => (saved = { ...saved, trending: draft.trending }),
        },
      ];
      for (const step of steps) {
        if (!step.changed) continue;
        try {
          await step.run();
        } catch (e) {
          toast({
            message: `${step.label}: ${apiErrorMessage(e, 'Could not save.')}`,
            tone: 'err',
          });
          setBase(saved);
          setDraft(rest);
          return;
        }
        step.apply();
      }
      setBase(saved);
      setDraft(rest);
      toast({ message: 'Saved', tone: 'ok' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Screen
      testID="screen-metadata-sources"
      title="Metadata sources"
      back={{ label: 'Settings', onPress: () => navigation.goBack() }}
      banner={
        online ? undefined : <OfflineBanner message="Sources open again when you reconnect." />
      }
      floating={
        dirty ? (
          <SaveBar
            dirty
            saving={saving}
            onDiscard={() => base && setDraft(base)}
            onSave={gate(() => void save())}
          />
        ) : undefined
      }
    >
      <AdminGate what="Metadata settings" testID="metadata-readonly-note">
        <View style={{ gap: 20 }}>
          <Lead>
            Where titles, covers and details come from. Turn sources off to skip them, and add keys
            where a source needs one.
          </Lead>
          <SettingsQueryState
            testID="metadata"
            online={online}
            isLoading={isLoading}
            isError={isError}
            hasData={loaded && draft !== null}
            onRetry={() => queries.forEach((q) => void q.refetch())}
            errorTitle="Couldn't load the metadata sources"
            skeletonHeight={320}
          >
            {draft && ctx ? (
              <>
                <View style={{ flexDirection: 'row' }}>
                  <Badge testID="meta-attention" tone={attention > 0 ? 'warn' : 'ok'} size="md">
                    {attention > 0 ? `${attention} need attention` : 'All ready'}
                  </Badge>
                </View>
                <View>
                  <ListGroup first testID="meta-list">
                    {META_SOURCES.map((src) => (
                      <SourceRow
                        key={src.id}
                        src={src}
                        ctx={ctx}
                        open={open === src.id}
                        onOpen={() => setOpen(open === src.id ? null : src.id)}
                        onToggle={(on) =>
                          src.toggle &&
                          patch({ providers: { ...draft.providers, [src.toggle]: on } })
                        }
                        secret={draft.secrets[src.id as SecretId] ?? ''}
                        onSecret={(v) => {
                          patch({ secrets: { ...draft.secrets, [src.id]: v } });
                          resetTest(src.id);
                        }}
                        test={{
                          status: tests[src.id] ?? 'idle',
                          message: testMsg[src.id] ?? 'The test failed.',
                        }}
                        onTest={gate(() => void runTest(src))}
                        disabled={disabledProps.disabled}
                      />
                    ))}
                  </ListGroup>
                  <Text style={[text.rowSub, { marginTop: 8, color: t.textMuted }]}>
                    Keyed sources aren&apos;t checked automatically, to save their quota. Use Test.
                  </Text>
                </View>

                <Card
                  testID="meta-flaresolverr"
                  title="FlareSolverr"
                  desc="A self-hosted proxy that solves Cloudflare's challenge. NovelUpdates requests go through it when set."
                >
                  <TextField
                    testID="fs-url"
                    label="URL"
                    value={draft.flare}
                    onChangeText={(v) => {
                      patch({ flare: v });
                      resetTest('flare');
                    }}
                    placeholder="http://flaresolverr:8191"
                    helper="Without it, Cloudflare blocks NovelUpdates for server requests."
                    keyboardType="url"
                    mono
                  />
                  <TestButton
                    testID="fs-test"
                    label="Test"
                    status={tests.flare ?? 'idle'}
                    disabled={disabledProps.disabled}
                    onPress={gate(() => void runFlareTest())}
                    okMessage="FlareSolverr reached NovelUpdates"
                    failMessage={testMsg.flare ?? 'The test failed.'}
                  />
                </Card>

                <Card
                  testID="meta-trending"
                  title="Discover trending"
                  desc="Which source fills the manga Trending now rail."
                >
                  <View accessibilityRole="radiogroup" style={{ gap: 8 }}>
                    {TRENDING.map((o) => {
                      const on = draft.trending === o.value;
                      const blocked = o.value === 'mal' && !stored.mal;
                      return (
                        <Pressable
                          key={o.value}
                          testID={o.testID}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: on, disabled: blocked }}
                          disabled={blocked}
                          onPress={() => patch({ trending: o.value })}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'flex-start',
                            gap: 12,
                            padding: 12,
                            borderRadius: 12,
                            borderWidth: 1,
                            borderColor: on ? t.primary : t.border,
                            backgroundColor: on ? t.elevated : TRANSPARENT,
                            opacity: blocked ? 0.5 : 1,
                          }}
                        >
                          <View
                            style={{
                              marginTop: 2,
                              width: 20,
                              height: 20,
                              borderRadius: 10,
                              borderWidth: 2,
                              borderColor: on ? t.primary : t.input,
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            {on ? (
                              <View
                                style={{
                                  width: 10,
                                  height: 10,
                                  borderRadius: 5,
                                  backgroundColor: t.primary,
                                }}
                              />
                            ) : null}
                          </View>
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <Text style={[text.body, { fontSize: 15, color: t.text }]}>
                              {o.title}
                            </Text>
                            <Text style={[text.rowSub, { color: t.textMuted }]}>
                              {blocked ? 'Needs a MyAnimeList client ID.' : o.desc}
                            </Text>
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                  {!stored.mal ? (
                    <Pressable
                      testID="meta-configure-mal"
                      accessibilityRole="button"
                      onPress={() => setOpen('mal')}
                      style={{ alignSelf: 'flex-start', minHeight: 36, justifyContent: 'center' }}
                    >
                      <Text
                        style={{ fontFamily: fonts.sans.medium, fontSize: 13.5, color: t.primary }}
                      >
                        Configure MyAnimeList
                      </Text>
                    </Pressable>
                  ) : null}
                </Card>
              </>
            ) : null}
          </SettingsQueryState>
        </View>
      </AdminGate>
    </Screen>
  );
}
