import type { Metadata } from 'next';
import { pageMetadata } from '../../../lib/seo';
import { ApiReference } from './ApiReference';

export const metadata: Metadata = pageMetadata({
  title: 'API reference - bookkeeprr',
  description:
    'Interactive OpenAPI reference for the bookkeeprr REST API, MCP OAuth endpoints, and the Readarr-compatible API surface.',
  path: '/docs/api/',
});

// Standalone, chrome-less route - opened in a new tab from the footer link.
// Elements brings its own sidebar layout and internal scroll.
export default function ApiDocsPage(): React.JSX.Element {
  return <ApiReference />;
}
