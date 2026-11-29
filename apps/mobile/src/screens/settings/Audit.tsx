import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Banner, Button, Chip, Lead, OfflineBanner, Screen } from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { text } from '@/theme/typography';
import { useAuditEventPages, useMe, type AuditFilter } from '@/api/hooks';
import { AuditEventRow, actorLabel } from '@/features/audit/AuditEventRow';
import { FilterInput } from '@/features/settings/server/FilterInput';
import { SettingsQueryState } from '@/features/settings/SettingsQueryState';
import { useIsOnline } from '@/features/system/online';

const FILTERS: Array<{ label: string; value: AuditFilter }> = [
  { label: 'All', value: 'all' },
  { label: 'Writes', value: 'writes' },
  { label: 'Sign-ins', value: 'logins' },
  { label: 'Errors', value: 'errors' },
];

function AuditAdminView() {
  const t = useTokens();
  const online = useIsOnline();
  const [filter, setFilter] = useState<AuditFilter>('all');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const q = useAuditEventPages(filter);

  const loaded = useMemo(() => q.data?.pages.flatMap((p) => p.rows) ?? [], [q.data]);
  const total = q.data?.pages[0]?.total ?? 0;
  const needle = query.trim().toLowerCase();
  const rows = useMemo(
    () =>
      needle === ''
        ? loaded
        : loaded.filter((e) =>
            `${e.action} ${actorLabel(e)} ${e.target} ${e.diff}`.toLowerCase().includes(needle),
          ),
    [loaded, needle],
  );

  return (
    <>
      <Lead>
        An append-only record of sign-ins and admin changes. Older events are removed on a schedule
        (see Housekeeping).
      </Lead>
      <View style={{ marginTop: 16 }}>
        <FilterInput
          testID="audit-search"
          value={query}
          onChangeText={setQuery}
          placeholder="Search actions, people or targets"
        />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
        {FILTERS.map((f) => (
          <Chip
            key={f.value}
            testID={`audit-filter-${f.value}`}
            active={filter === f.value}
            onPress={() => setFilter(f.value)}
          >
            {f.label}
          </Chip>
        ))}
      </View>
      <SettingsQueryState
        testID="audit"
        online={online}
        isLoading={q.isLoading}
        isError={q.isError}
        hasData={q.data !== undefined}
        onRetry={() => void q.refetch()}
        errorTitle="Couldn't load audit events"
        skeletonHeight={260}
      >
        <Text
          testID="audit-count"
          style={[text.monoSm, { marginTop: 12, fontSize: 11.5, color: t.textMuted }]}
        >
          {needle === ''
            ? `Showing ${rows.length} of ${total} events`
            : `${rows.length} of ${loaded.length} loaded events match`}
        </Text>
        {rows.length === 0 ? (
          <Text
            testID="audit-empty"
            style={[text.body, { marginTop: 32, textAlign: 'center', color: t.textMuted }]}
          >
            {needle === ''
              ? 'No events match this filter.'
              : q.hasNextPage
                ? 'No loaded events match. Load older events to search further back.'
                : 'No events match.'}
          </Text>
        ) : (
          <View
            style={{
              marginTop: 8,
              borderRadius: 16,
              borderWidth: 1,
              borderColor: t.border,
              backgroundColor: t.surface,
              overflow: 'hidden',
            }}
          >
            {rows.map((e, i) => (
              <AuditEventRow
                key={e.id}
                event={e}
                expanded={open === e.id}
                last={i === rows.length - 1}
                onPress={() => setOpen(open === e.id ? null : e.id)}
              />
            ))}
          </View>
        )}
        <View style={{ marginTop: 12 }}>
          <Button
            testID="audit-load-older"
            label={q.hasNextPage ? 'Load older events' : 'No older events'}
            variant="secondary"
            loading={q.isFetchingNextPage}
            disabled={!q.hasNextPage || !online}
            onPress={() => void q.fetchNextPage()}
          />
        </View>
      </SettingsQueryState>
    </>
  );
}

export default function Audit() {
  const navigation = useNavigation();
  const me = useMe();
  const online = useIsOnline();
  const isAdmin = me.data?.role === 'admin';
  return (
    <Screen
      testID="screen-audit"
      title="Audit log"
      back={{ label: 'Settings', onPress: () => navigation.goBack() }}
      banner={
        isAdmin && !online ? (
          <OfflineBanner message="The audit log opens again when you reconnect." />
        ) : undefined
      }
    >
      {me.data !== undefined && !isAdmin ? (
        <Banner tone="info" testID="audit-readonly-note">
          The audit log requires an administrator account.
        </Banner>
      ) : isAdmin ? (
        <AuditAdminView />
      ) : null}
    </Screen>
  );
}
