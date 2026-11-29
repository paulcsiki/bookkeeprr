import type { ReactNode } from 'react';
import { useNavigation } from '@react-navigation/native';
import { Banner, OfflineBanner, Screen } from '@/components/kit';
import { useMe } from '@/api/hooks';
import { useIsOnline } from '@/features/system/online';

/**
 * Shared frame of the admin settings pages for the library and downloads
 * group: a pushed `Screen` (back to Settings), the standing offline banner,
 * the floating save bar, and the administrator gate (a member who reaches a
 * page by a deep link gets a note, not a form).
 */
export function LibraryPage({
  title,
  testID,
  readonlyTestID,
  memberReadOnly = false,
  offlineMessage = 'These settings load again when you reconnect.',
  floating,
  actions,
  header,
  refreshing,
  onRefresh,
  scroll,
  children,
}: {
  title: string;
  /** testID of the screen root (`screen-...`). */
  testID: string;
  /** testID of the member note (`...-readonly-note`). */
  readonlyTestID: string;
  /** Members may read this page (the server lets them GET it): show the
   *  content under a note instead of hiding it. The page disables its own
   *  editing for non-admins. */
  memberReadOnly?: boolean | undefined;
  offlineMessage?: string | undefined;
  floating?: ReactNode | undefined;
  actions?: ReactNode | undefined;
  header?: ReactNode | undefined;
  /** Pull to refresh (screens whose data changes on the server, like replays). */
  refreshing?: boolean | undefined;
  onRefresh?: (() => void) | undefined;
  /** `false` when the page body is a list that scrolls itself (virtualized). */
  scroll?: boolean | undefined;
  children: ReactNode;
}) {
  const navigation = useNavigation();
  const online = useIsOnline();
  const me = useMe();
  const isAdmin = me.data?.role === 'admin';
  return (
    <Screen
      testID={testID}
      title={title}
      back={{ label: 'Settings', onPress: () => navigation.goBack() }}
      actions={actions}
      header={header}
      banner={online ? undefined : <OfflineBanner message={offlineMessage} />}
      floating={isAdmin ? floating : undefined}
      refreshing={refreshing}
      onRefresh={onRefresh}
      scroll={scroll}
    >
      {me.data !== undefined && !isAdmin && memberReadOnly ? (
        <>
          <Banner tone="info" testID={readonlyTestID}>
            {`Only an administrator can change ${title.toLowerCase()}.`}
          </Banner>
          {children}
        </>
      ) : me.data !== undefined && !isAdmin ? (
        <Banner tone="info" testID={readonlyTestID}>
          {title} settings require an administrator account.
        </Banner>
      ) : isAdmin ? (
        children
      ) : null}
    </Screen>
  );
}
