import { useNavigation } from '@react-navigation/native';
import { Banner, Button, OfflineBanner, Screen } from '@/components/kit';
import { useMe } from '@/api/hooks';
import { ApiKeyPanel } from '@/features/settings/api/ApiKeyPanel';
import { useIsOnline } from '@/features/system/online';

export default function ApiAccess() {
  const navigation = useNavigation();
  const me = useMe();
  const online = useIsOnline();
  const isAdmin = me.data?.role === 'admin';

  return (
    <Screen
      testID="screen-api-access"
      title="API access"
      back={{ label: 'Settings', onPress: () => navigation.goBack() }}
      banner={
        isAdmin && !online ? (
          <OfflineBanner message="API access opens again when you reconnect." />
        ) : undefined
      }
    >
      {me.data !== undefined && !isAdmin ? (
        <Banner tone="info" testID="apikey-readonly-note">
          API access requires an administrator account.
        </Banner>
      ) : isAdmin ? (
        <ApiKeyPanel />
      ) : me.isError ? (
        <>
          <Banner tone="err" testID="apikey-me-error">
            Couldn&apos;t check your account permissions.
          </Banner>
          <Button
            label="Retry"
            variant="secondary"
            onPress={() => void me.refetch()}
            testID="btn-apikey-me-retry"
            style={{ marginTop: 12, alignSelf: 'flex-start' }}
          />
        </>
      ) : null}
    </Screen>
  );
}
