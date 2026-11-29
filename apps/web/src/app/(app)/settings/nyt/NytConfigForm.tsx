'use client';

import { Newspaper } from 'lucide-react';
import { KeyedSourceCard } from '../metadata/KeyedSourceCard';
import { sendJson } from '../metadata/api';

/** '' keeps the stored key (the API has no clear). */
export function saveNyt(apiKey: string): Promise<void> {
  return sendJson('/api/settings/nyt', 'PUT', { apiKey });
}

/** Sends the typed key so it can be tested before saving; blank tests the stored one. */
export function testNyt(apiKey: string): Promise<void> {
  return sendJson('/api/settings/nyt/test', 'POST', apiKey.length > 0 ? { apiKey } : {});
}

export function NytCard({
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
      id="nyt"
      icon={Newspaper}
      title="New York Times Books API"
      desc="Audiobook bestseller lists (audio fiction and audio nonfiction) for Discover."
      how={
        <>
          Get a free key at{' '}
          <a
            href="https://developer.nytimes.com"
            className="font-medium text-primary hover:underline"
            target="_blank"
            rel="noopener noreferrer"
          >
            developer.nytimes.com
          </a>
          : sign in, create an app, then enable the <span className="font-mono">Books API</span> for
          it. Copy the app&rsquo;s <span className="font-mono">API Key</span> here.
        </>
      }
      secretLabel="API key"
      inputId="nyt-api-key"
      stored={stored}
      value={value}
      onChange={onChange}
      test={testNyt}
    />
  );
}
