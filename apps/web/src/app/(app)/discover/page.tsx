import { Suspense } from 'react';
import './discover.css';
import { DiscoverClient } from './DiscoverClient';

export const metadata = {
  title: 'Discover · bookkeeprr',
};

export default function DiscoverPage(): React.JSX.Element {
  // Suspense: DiscoverClient reads `?q=` via useSearchParams.
  return (
    <Suspense>
      <DiscoverClient />
    </Suspense>
  );
}
