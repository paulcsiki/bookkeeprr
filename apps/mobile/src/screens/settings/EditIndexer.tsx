import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AlertTriangle, Trash2 } from 'lucide-react-native';
import {
  AdaptiveSheet,
  Banner,
  Button,
  Card,
  Chip,
  CONTENT_TYPES,
  EmptyState,
  Field,
  Lead,
  NumberStepper,
  OfflineBanner,
  SaveBar,
  Screen,
  SecretField,
  Segmented,
  Skeleton,
  TextField,
  toast,
  TYPE_PLURAL,
  TypeChips,
  useDirty,
} from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { text } from '@/theme/typography';
import { apiErrorMessage } from '@/api/error-message';
import {
  useCreateIndexer,
  useDeleteIndexer,
  useIndexers,
  useMe,
  useTorznabCaps,
  useUpdateIndexer,
} from '@/api/hooks';
import {
  parseIndexerConfig,
  type ContentType,
  type IndexerKind,
  type IndexerView,
  type NyaaCategory,
} from '@/api/schemas';
import {
  DEFAULT_TYPES,
  KIND_LABEL,
  KINDS,
  MAM_URL,
  MAX_POLL_MINUTES,
  MIN_POLL_MINUTES,
  buildConfig,
  emptyForm,
  flattenCaps,
  formProblem,
  fromKitType,
  isProwlarrManaged,
  seedForm,
  toKitType,
  type IndexerForm,
} from '@/features/settings/indexers/form';
import { AdminOnlyNote, Note } from '@/features/settings/sources/common';
import { SettingsOfflineState } from '@/features/settings/SettingsOfflineState';
import { useIsOnline, useOnlineGate } from '@/features/system/online';
import type { SettingsStackParamList } from '@/navigation/types';

type Nav = NativeStackNavigationProp<SettingsStackParamList, 'EditIndexer'>;
type Rt = RouteProp<SettingsStackParamList, 'EditIndexer'>;

const NYAA_CATEGORIES: { value: NyaaCategory; label: string }[] = [
  { value: '3_1', label: '3_1 English' },
  { value: '3_3', label: '3_3 Raw' },
];

/** The form body. Seeded once: in edit mode mount it only after the indexer resolved. */
function EditIndexerForm({ indexer }: { indexer: IndexerView | undefined }) {
  const t = useTokens();
  const nav = useNavigation<Nav>();
  const online = useIsOnline();
  const { gate, disabledProps } = useOnlineGate();
  const create = useCreateIndexer();
  const update = useUpdateIndexer();
  const del = useDeleteIndexer();
  const caps = useTorznabCaps();
  const isEdit = indexer !== undefined;

  const managed = useMemo(() => {
    if (!indexer) return false;
    try {
      return isProwlarrManaged(parseIndexerConfig(indexer.configJson));
    } catch {
      return false;
    }
  }, [indexer]);

  const s = useDirty<IndexerForm>(indexer ? seedForm(indexer) : emptyForm());
  const f = s.v;
  const stored = indexer?.secretStored === true;
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);

  const capOptions = useMemo(() => flattenCaps(caps.data), [caps.data]);
  const typeSet = useMemo(() => new Set<ContentType>(f.contentTypes.map(toKitType)), [f]);
  const problem = formProblem(f, isEdit);
  const saving = create.isPending || update.isPending;

  function patch(p: Partial<IndexerForm>) {
    setError(null);
    s.set(p);
  }
  function setKind(kind: IndexerKind) {
    caps.reset();
    patch({
      kind,
      contentTypes: [...DEFAULT_TYPES[kind]],
      categories: {},
      username: '',
      passkey: '',
      apiKey: '',
      mamId: '',
      proxyUrl: '',
      queryTemplate: kind === 'mam' ? '{title}' : '{title} {extra}',
      baseUrl: kind === 'mam' ? MAM_URL : f.baseUrl === MAM_URL ? '' : f.baseUrl,
    });
  }
  function setTypes(next: Set<ContentType>) {
    patch({ contentTypes: CONTENT_TYPES.filter((x) => next.has(x)).map(fromKitType) });
  }
  function setCategory(ct: ReturnType<typeof fromKitType>, value: string) {
    patch({ categories: { ...f.categories, [ct]: value } });
  }
  function toggleCap(ct: ReturnType<typeof fromKitType>, id: string) {
    const cur = (f.categories[ct] ?? '')
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
    setCategory(ct, (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]).join(','));
  }
  function fetchCaps() {
    setError(null);
    caps.mutate(
      { url: f.baseUrl, apiKey: f.apiKey, ...(isEdit ? { indexerId: indexer.id } : {}) },
      {
        onSuccess: (r) =>
          toast({ message: `Connected: ${r.categories.length} categories`, tone: 'ok' }),
        onError: () => setError('Could not fetch capabilities. Check the URL and key.'),
      },
    );
  }

  function save() {
    if (problem) {
      setError(problem);
      return;
    }
    const configJson = buildConfig(f);
    const fail = (e: unknown) => setError(apiErrorMessage(e, 'Could not save the indexer.'));
    if (isEdit) {
      update.mutate(
        { id: indexer.id, name: f.name.trim(), configJson },
        {
          onSuccess: () => {
            s.commit();
            toast({ message: 'Saved', tone: 'ok' });
            nav.goBack();
          },
          onError: fail,
        },
      );
    } else {
      create.mutate(
        {
          kind: f.kind,
          name: f.name.trim(),
          baseUrl: f.baseUrl.trim(),
          enabled: false,
          configJson,
        },
        {
          onSuccess: () => {
            toast({ message: 'Indexer added', tone: 'ok' });
            nav.goBack();
          },
          onError: fail,
        },
      );
    }
  }
  function remove() {
    if (!indexer) return;
    del.mutate(indexer.id, {
      onSuccess: () => {
        setConfirm(false);
        toast({ message: 'Indexer deleted' });
        nav.goBack();
      },
      onError: (e) => {
        setConfirm(false);
        toast({ message: apiErrorMessage(e, 'Could not delete the indexer.'), tone: 'err' });
      },
    });
  }

  const urlLabel = f.kind === 'torznab' ? 'Torznab URL' : 'Base URL';
  return (
    <>
      <Screen
        testID="screen-edit-indexer"
        title={indexer?.name ?? 'Add indexer'}
        back={{ label: 'Indexers', onPress: () => nav.goBack() }}
        banner={
          online ? undefined : <OfflineBanner message="Saving needs a connection to the server." />
        }
        floating={
          isEdit && s.dirty ? (
            <SaveBar
              dirty
              error={problem}
              saving={saving}
              onDiscard={() => {
                setError(null);
                s.discard();
              }}
              onSave={gate(save)}
            />
          ) : undefined
        }
      >
        <View style={{ gap: 20 }}>
          <Lead>
            {!isEdit
              ? 'New indexers start off. Turn them on from the list once they are set up.'
              : managed
                ? 'Managed by Prowlarr: its name and URL follow Prowlarr on each sync. Your changes to content types, categories, the query template, the check interval and on/off are kept.'
                : 'Changes apply on the next poll.'}
          </Lead>

          {!isEdit || !managed ? (
            <Card title="Indexer" testID="ei-card-indexer">
              {!isEdit ? (
                <Field label="Kind">
                  <Segmented<IndexerKind>
                    testID="ei-kind"
                    label="Kind"
                    size="sm"
                    dense
                    value={f.kind}
                    onChange={setKind}
                    options={KINDS.map((k) => ({
                      value: k,
                      label: KIND_LABEL[k],
                      testID: `ei-kind-${k}`,
                    }))}
                  />
                </Field>
              ) : null}
              <TextField
                testID="ei-name"
                label="Name"
                value={f.name}
                onChangeText={(v) => patch({ name: v })}
                placeholder={`e.g. ${KIND_LABEL[f.kind]}`}
                autoCapitalize="sentences"
              />
              {!isEdit ? (
                <TextField
                  testID="ei-baseurl"
                  label={urlLabel}
                  value={f.baseUrl}
                  onChangeText={(v) => patch({ baseUrl: v })}
                  placeholder={
                    f.kind === 'torznab'
                      ? 'http://prowlarr:9696/1/api'
                      : f.kind === 'nyaa'
                        ? 'https://nyaa.si'
                        : 'https://'
                  }
                  helper={
                    f.kind === 'torznab'
                      ? 'The Torznab endpoint of one Prowlarr or Jackett indexer.'
                      : undefined
                  }
                  keyboardType="url"
                  mono
                />
              ) : (
                <Field label={urlLabel}>
                  <Text
                    testID="ei-baseurl-fixed"
                    selectable
                    style={[text.monoSm, { fontSize: 13, color: t.text }]}
                  >
                    {f.baseUrl}
                  </Text>
                </Field>
              )}
            </Card>
          ) : null}

          {!managed ? (
            <Card title="Credentials" testID="ei-card-credentials">
              {f.kind === 'torznab' ? (
                <>
                  <SecretField
                    testID="ei-apikey"
                    label="API key"
                    stored={stored}
                    value={f.apiKey}
                    onChangeText={(v) => patch({ apiKey: v })}
                    placeholder="Torznab API key"
                  />
                  <Button
                    testID="ei-fetch-caps"
                    label={
                      caps.isPending
                        ? 'Fetching'
                        : caps.isSuccess
                          ? 'Capabilities loaded'
                          : 'Fetch capabilities'
                    }
                    variant="secondary"
                    size="lg"
                    loading={caps.isPending}
                    disabled={f.baseUrl.trim() === '' || disabledProps.disabled}
                    onPress={gate(fetchCaps)}
                  />
                </>
              ) : null}
              {f.kind === 'filelist' ? (
                <>
                  <TextField
                    testID="ei-username"
                    label="Username"
                    value={f.username}
                    onChangeText={(v) => patch({ username: v })}
                  />
                  <SecretField
                    testID="ei-passkey"
                    label="Passkey"
                    stored={stored}
                    value={f.passkey}
                    onChangeText={(v) => patch({ passkey: v })}
                  />
                </>
              ) : null}
              {f.kind === 'mam' ? (
                <>
                  <SecretField
                    testID="ei-mamid"
                    label="mam_id session"
                    stored={stored}
                    value={f.mamId}
                    onChangeText={(v) => patch({ mamId: v })}
                    placeholder="mam_id cookie value"
                    hint="IP-locked. Create a dedicated session in MAM's security settings."
                  />
                  <TextField
                    testID="ei-proxyurl"
                    label="HTTP proxy URL"
                    value={f.proxyUrl}
                    onChangeText={(v) => patch({ proxyUrl: v })}
                    placeholder="http://gluetun:8888"
                    helper="Search and .torrent downloads go through this proxy so MAM sees the same IP as your torrent client. Leave empty to connect directly."
                    keyboardType="url"
                    mono
                  />
                </>
              ) : null}
              {f.kind === 'nyaa' ? (
                <Note testID="ei-nyaa-note">Nyaa needs no credentials.</Note>
              ) : null}
            </Card>
          ) : null}

          <Card title="Searching" testID="ei-card-searching">
            <TextField
              testID="ei-query"
              label="Query template"
              value={f.queryTemplate}
              onChangeText={(v) => patch({ queryTemplate: v })}
              helper="Tokens: {title}, {extra}."
              mono
            />
            <TypeChips testID="ei-ct" label="Search for" value={typeSet} onChange={setTypes} />
            {CONTENT_TYPES.filter((x) => typeSet.has(x)).map((x) => {
              const ct = fromKitType(x);
              return (
                <Field key={x} label={`${TYPE_PLURAL[x]} category`}>
                  {f.kind === 'nyaa' ? (
                    <Segmented<NyaaCategory>
                      testID={`ei-cat-${ct}`}
                      label={`${TYPE_PLURAL[x]} category`}
                      size="sm"
                      value={f.categories[ct] === '3_3' ? '3_3' : '3_1'}
                      onChange={(v) => setCategory(ct, v)}
                      options={NYAA_CATEGORIES}
                    />
                  ) : f.kind === 'torznab' && capOptions.length > 0 ? (
                    <View
                      testID={`ei-cat-${ct}`}
                      style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}
                    >
                      {capOptions.map((o) => (
                        <Chip
                          key={o.id}
                          testID={`ei-cat-${ct}-${o.id}`}
                          active={(f.categories[ct] ?? '')
                            .split(',')
                            .map((v) => v.trim())
                            .includes(o.id)}
                          onPress={() => toggleCap(ct, o.id)}
                        >
                          {`${o.id} · ${o.label}`}
                        </Chip>
                      ))}
                    </View>
                  ) : (
                    <TextField
                      testID={`ei-cat-${ct}`}
                      label=""
                      value={f.categories[ct] ?? ''}
                      onChangeText={(v) => setCategory(ct, v)}
                      keyboardType={f.kind === 'torznab' ? 'default' : 'number-pad'}
                      placeholder={
                        f.kind === 'torznab'
                          ? 'Fetch capabilities, or enter ids (comma separated)'
                          : 'Category id'
                      }
                      mono
                    />
                  )}
                </Field>
              );
            })}
            {f.contentTypes.length === 0 ? (
              <Text testID="ei-no-types" style={[text.rowSub, { color: t.warn }]}>
                Pick at least one content type, or this indexer is never searched.
              </Text>
            ) : null}
            <NumberStepper
              testID="ei-poll"
              label="Check for new releases every"
              unit="min"
              value={f.pollMinutes}
              onChange={(v) => patch({ pollMinutes: v })}
              min={MIN_POLL_MINUTES}
              max={MAX_POLL_MINUTES}
              step={5}
            />
          </Card>

          {error !== null ? (
            <Banner tone="err" testID="ei-error">
              {error}
            </Banner>
          ) : null}

          {!isEdit ? (
            <Button
              testID="ei-save"
              label="Add indexer"
              size="lg"
              loading={saving}
              disabled={f.name.trim() === '' || f.baseUrl.trim() === '' || disabledProps.disabled}
              onPress={gate(save)}
            />
          ) : (
            <Button
              testID="ei-delete"
              label="Delete indexer"
              icon={Trash2}
              variant="secondary"
              size="lg"
              disabled={disabledProps.disabled}
              onPress={() => setConfirm(true)}
            />
          )}
        </View>
      </Screen>

      <AdaptiveSheet
        testID="ei-delete-sheet"
        open={confirm}
        onClose={() => setConfirm(false)}
        label="Delete indexer"
        title={`Delete ${indexer?.name ?? 'indexer'}?`}
        sub="This also removes its cached releases. It can't be undone."
      >
        <View style={{ paddingHorizontal: 20, paddingBottom: 20 }}>
          <Button
            testID="ei-delete-confirm"
            label="Delete indexer"
            variant="danger"
            size="lg"
            loading={del.isPending}
            onPress={remove}
          />
        </View>
      </AdaptiveSheet>
    </>
  );
}

/** Settings > Indexers > add or edit one indexer. */
export default function EditIndexer() {
  const nav = useNavigation<Nav>();
  const indexerId = useRoute<Rt>().params?.indexerId;
  const isEdit = indexerId != null;
  const q = useIndexers();
  const online = useIsOnline();
  const me = useMe();
  const isAdmin = me.data?.role === 'admin';
  const indexer = isEdit ? q.data?.indexers.find((i) => i.id === indexerId) : undefined;

  const shell = (children: React.ReactNode) => (
    <Screen
      testID="screen-edit-indexer"
      title={isEdit ? 'Edit indexer' : 'Add indexer'}
      back={{ label: 'Indexers', onPress: () => nav.goBack() }}
    >
      {children}
    </Screen>
  );

  if (me.data === undefined && !online) return shell(<SettingsOfflineState />);
  if (me.data !== undefined && !isAdmin) {
    return shell(<AdminOnlyNote what="Indexer settings" testID="indexers-readonly-note" />);
  }
  if (isEdit && indexer === undefined) {
    if (!online && q.data === undefined) return shell(<SettingsOfflineState />);
    if (q.isLoading) {
      return shell(
        <View testID="edit-indexer-loading">
          <Skeleton variant="card" height={220} />
        </View>,
      );
    }
    if (q.isError) {
      return shell(
        <EmptyState
          layout="screen"
          variant="err"
          icon={AlertTriangle}
          title="Couldn't load indexers"
          body="The server didn't answer. Check your connection and try again."
          actionLabel="Try again"
          onAction={() => void q.refetch()}
          actionTestID="edit-indexer-retry"
          testID="edit-indexer-load-error"
        />,
      );
    }
    return shell(
      <EmptyState
        layout="screen"
        variant="err"
        icon={AlertTriangle}
        title="Couldn't find that indexer"
        body="It may have been deleted."
        testID="edit-indexer-missing"
      />,
    );
  }
  return <EditIndexerForm indexer={indexer} />;
}
