import type { Metadata } from 'next';
import { NotFoundView } from './home/NotFoundView';

export const metadata: Metadata = {
  title: 'Page not found - bookkeeprr',
  description: 'Nothing shelved at this address.',
  robots: {
    index: false,
    follow: true,
  },
};

export default function NotFound(): React.JSX.Element {
  return <NotFoundView />;
}
