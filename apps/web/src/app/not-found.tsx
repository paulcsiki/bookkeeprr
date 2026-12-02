import type { Metadata } from 'next';
import AppLayout from '@/app/(app)/layout';
import { NotFoundPage } from '@/components/shell/NotFoundPage';

export const metadata: Metadata = {
  title: 'Not found · bookkeeprr',
};

export default function RootNotFound(): React.JSX.Element {
  return (
    <AppLayout>
      <NotFoundPage />
    </AppLayout>
  );
}
