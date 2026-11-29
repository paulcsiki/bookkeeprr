import { useMemo, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Plus, Search } from 'lucide-react-native';
import {
  BarIconButton,
  Badge,
  Lead,
  ListGroup,
  OfflineBanner,
  Screen,
  Segmented,
  Toggle,
  toast,
} from '@/components/kit';
import { TRANSPARENT } from '@/theme/color';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { apiErrorMessage } from '@/api/error-message';
import { useIndexers, useMe, useUpdateIndexer } from '@/api/hooks';
import type { IndexerView } from '@/api/schemas';
import { ProwlarrCard } from '@/features/settings/indexers/ProwlarrCard';
import { listKindLabel, listTypes, polledLabel } from '@/features/settings/indexers/form';
import { AdminGate, TypeDots, agoLabel } from '@/features/settings/sources/common';
import { SettingsQueryState } from '@/features/settings/SettingsQueryState';
import { useIsOnline } from '@/features/system/online';
import type { SettingsStackParamList } from '@/navigation/types';

type Filter = 'all' | 'on' | 'off';

function IndexerRow({
  indexer,
  last,
  disabled,
  onOpen,
  onToggle,
}: {
  indexer: IndexerView;
  last?: boolean;
  disabled: boolean;
  onOpen: () => void;
  onToggle: (on: boolean) => void;
}) {
  const t = useTokens();
  const types = listTypes(indexer);
  const prowlarr = listKindLabel(indexer) === 'via Prowlarr';
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        borderBottomWidth: last ? 0 : 1,
        borderBottomColor: t.border,
      }}
    >
      <Pressable
        testID={`indexer-row-${indexer.id}`}
        accessibilityRole="button"
        accessibilityLabel={`Edit ${indexer.name}`}
        onPress={onOpen}
        style={({ pressed }) => ({
          flex: 1,
          minWidth: 0,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
          paddingVertical: 12,
          paddingLeft: 14,
          opacity: indexer.enabled ? 1 : 0.55,
          backgroundColor: pressed ? t.hover : TRANSPARENT,
        })}
      >
        <View
          style={{
            width: 8,
            height: 8,
            borderRadius: 4,
            backgroundColor: indexer.enabled ? t.ok : t.textMuted,
          }}
        />
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text numberOfLines={1} style={[text.rowLabel, { flexShrink: 1, color: t.text }]}>
              {indexer.name}
            </Text>
            <Badge tone={prowlarr ? 'neutral' : 'primary'}>{listKindLabel(indexer)}</Badge>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TypeDots types={types} />
            <Text
              numberOfLines={1}
              style={{ fontFamily: fonts.mono.regular, fontSize: 11.5, color: t.textMuted }}
            >
              {polledLabel(indexer, agoLabel)}
            </Text>
          </View>
        </View>
      </Pressable>
      <View style={{ paddingHorizontal: 14 }}>
        <Toggle
          testID={`indexer-enabled-${indexer.id}`}
          accessibilityLabel={`Use ${indexer.name}`}
          on={indexer.enabled}
          disabled={disabled}
          onChange={onToggle}
        />
      </View>
    </View>
  );
}

function FilterInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useTokens();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        height: 44,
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
        testID="indexer-filter"
        accessibilityLabel="Filter indexers"
        value={value}
        onChangeText={onChange}
        placeholder="Filter indexers"
        placeholderTextColor={t.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        selectionColor={t.primary}
        style={{
          flex: 1,
          minWidth: 0,
          paddingVertical: 0,
          fontFamily: fonts.sans.regular,
          fontSize: 16,
          color: t.text,
        }}
      />
    </View>
  );
}

/** Settings > Indexers: Prowlarr sync and the list of indexers. */
export default function Indexers() {
  const t = useTokens();
  const nav = useNavigation<NativeStackNavigationProp<SettingsStackParamList>>();
  const online = useIsOnline();
  const me = useMe();
  const isAdmin = me.data?.role === 'admin';
  const q = useIndexers();
  const update = useUpdateIndexer();

  const [filter, setFilter] = useState<Filter>('all');
  const [needle, setNeedle] = useState('');

  const all = q.data?.indexers ?? [];
  const shown = useMemo(() => {
    const n = needle.trim().toLowerCase();
    return all.filter(
      (i) =>
        (filter === 'all' || (filter === 'on' ? i.enabled : !i.enabled)) &&
        (n === '' || i.name.toLowerCase().includes(n) || i.baseUrl.toLowerCase().includes(n)),
    );
  }, [all, filter, needle]);

  function toggle(i: IndexerView, on: boolean) {
    update.mutate(
      { id: i.id, enabled: on },
      {
        onSuccess: () => toast({ message: `${i.name} ${on ? 'on' : 'off'}` }),
        onError: (e) =>
          toast({ message: apiErrorMessage(e, `Could not update ${i.name}.`), tone: 'err' }),
      },
    );
  }

  return (
    <Screen
      testID="screen-indexers"
      title="Indexers"
      back={{ label: 'Settings', onPress: () => nav.goBack() }}
      actions={
        isAdmin ? (
          <BarIconButton
            testID="indexer-add"
            icon={Plus}
            label="Add indexer"
            onPress={() => nav.navigate('EditIndexer', {})}
          />
        ) : undefined
      }
      banner={
        online ? undefined : <OfflineBanner message="Indexers open again when you reconnect." />
      }
    >
      <AdminGate what="Indexer settings" testID="indexers-readonly-note">
        <View style={{ gap: 20 }}>
          <Lead>
            Where bookkeeprr looks for releases. Disabled indexers are skipped by polls and
            searches.
          </Lead>
          <SettingsQueryState
            testID="indexers"
            online={online}
            isLoading={q.isLoading}
            isError={q.isError}
            hasData={q.data !== undefined}
            onRetry={() => void q.refetch()}
            errorTitle="Couldn't load indexers"
            skeletonHeight={220}
          >
            <ProwlarrCard />
            <View style={{ gap: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                <Text
                  accessibilityRole="header"
                  style={[text.cardTitle, { flex: 1, fontSize: 16, color: t.text }]}
                >
                  Indexers
                </Text>
                <Text
                  testID="indexers-count"
                  style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: t.textMuted }}
                >
                  {all.filter((i) => i.enabled).length} of {all.length} on
                </Text>
              </View>
              <FilterInput value={needle} onChange={setNeedle} />
              <Segmented<Filter>
                testID="indexers-filter"
                label="Show"
                size="sm"
                value={filter}
                onChange={setFilter}
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'on', label: 'On' },
                  { value: 'off', label: 'Off' },
                ]}
              />
              {shown.length === 0 ? (
                <Text
                  testID="indexers-empty"
                  style={[text.body, { marginTop: 20, textAlign: 'center', color: t.textMuted }]}
                >
                  {all.length > 0
                    ? 'No indexers match.'
                    : 'No indexers yet. Add one, or sync them from Prowlarr.'}
                </Text>
              ) : (
                <ListGroup first testID="indexers-list">
                  {shown.map((ix) => (
                    <IndexerRow
                      key={ix.id}
                      indexer={ix}
                      disabled={!online}
                      onOpen={() => nav.navigate('EditIndexer', { indexerId: ix.id })}
                      onToggle={(on) => toggle(ix, on)}
                    />
                  ))}
                </ListGroup>
              )}
              <Text style={[text.rowSub, { color: t.textMuted }]}>
                Tap an indexer to edit it. The Suwayomi indexer is managed under Download clients.
              </Text>
            </View>
          </SettingsQueryState>
        </View>
      </AdminGate>
    </Screen>
  );
}
