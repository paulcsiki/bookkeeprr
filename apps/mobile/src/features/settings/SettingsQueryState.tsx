import type { ReactNode } from 'react';
import { View } from 'react-native';
import { AlertTriangle } from 'lucide-react-native';
import { EmptyState, Skeleton } from '@/components/kit';
import { SettingsOfflineState } from './SettingsOfflineState';

/**
 * The shared loading / error / offline states of a settings page that loads a
 * server query: offline with nothing loaded shows `SettingsOfflineState`, a
 * first load shows a skeleton card (`${testID}-loading`), a failed load with
 * nothing to show offers a retry (`${testID}-error`, `${testID}-retry`), and
 * otherwise `children` render.
 */
export function SettingsQueryState({
  online,
  isLoading,
  isError,
  hasData,
  onRetry,
  errorTitle,
  skeletonHeight = 140,
  testID,
  children,
}: {
  online: boolean;
  isLoading: boolean;
  isError: boolean;
  hasData: boolean;
  onRetry: () => void;
  errorTitle: string;
  skeletonHeight?: number | undefined;
  testID: string;
  children: ReactNode;
}) {
  if (!online && !hasData) return <SettingsOfflineState />;
  if (isLoading && !hasData) {
    return (
      <View testID={`${testID}-loading`} style={{ marginTop: 24 }}>
        <Skeleton variant="card" height={skeletonHeight} />
      </View>
    );
  }
  if (isError && !hasData) {
    return (
      <EmptyState
        layout="screen"
        variant="err"
        icon={AlertTriangle}
        title={errorTitle}
        body="The server didn't answer. Check your connection and try again."
        actionLabel="Try again"
        onAction={onRetry}
        actionTestID={`${testID}-retry`}
        testID={`${testID}-error`}
      />
    );
  }
  return <>{children}</>;
}
