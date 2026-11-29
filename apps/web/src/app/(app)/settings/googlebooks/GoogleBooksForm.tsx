'use client';

import { Library } from 'lucide-react';
import { KeyedSourceCard } from '../metadata/KeyedSourceCard';
import { sendJson } from '../metadata/api';

/** '' keeps the stored key (the API has no clear). */
export function saveGoogleBooks(apiKey: string): Promise<void> {
  return sendJson('/api/settings/googlebooks', 'PUT', { apiKey });
}

/** Google Books has no test endpoint, so the card shows whether a key is set. */
export function GoogleBooksCard({
  stored,
  value,
  onChange,
}: {
  stored: boolean;
  value: string;
  onChange: (v: string) => void;
}): React.JSX.Element {
  return (
    <KeyedSourceCard
      id="googlebooks"
      icon={Library}
      title="Google Books"
      desc="Optional. Novel and ebook volume counts, covers and descriptions. Works without a key at a low daily quota; add a key to raise it."
      how="Create a key in the Google Cloud console and enable the Books API."
      secretLabel="API key"
      inputId="googlebooks-api-key"
      stored={stored}
      value={value}
      onChange={onChange}
    />
  );
}
