'use client';

import { TrendingUp } from 'lucide-react';
import { KeyedSourceCard } from '../metadata/KeyedSourceCard';
import { sendJson } from '../metadata/api';

/** '' keeps the stored Client ID (the API has no clear). */
export function saveMal(clientId: string): Promise<void> {
  return sendJson('/api/settings/mal', 'PUT', { clientId });
}

/** Sends the typed Client ID so it can be tested before saving; blank tests the stored one. */
export function testMal(clientId: string): Promise<void> {
  return sendJson('/api/settings/mal/test', 'POST', clientId.length > 0 ? { clientId } : {});
}

export function MalCard({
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
      id="mal"
      icon={TrendingUp}
      title="MyAnimeList"
      desc="Manga search, metadata lookups and the popularity ranking for Discover."
      how={
        <>
          Create an API application at{' '}
          <a
            href="https://myanimelist.net/apiconfig"
            className="font-medium text-primary hover:underline"
            target="_blank"
            rel="noopener noreferrer"
          >
            myanimelist.net/apiconfig
          </a>{' '}
          (account settings, API). Its form asks for an{' '}
          <span className="font-mono">App Redirect URL</span>; bookkeeprr does not use a callback,
          so any placeholder such as <span className="font-mono">http://localhost</span> works. Copy
          the <span className="font-mono">Client ID</span> here.
        </>
      }
      secretLabel="Client ID"
      inputId="mal-client-id"
      stored={stored}
      value={value}
      onChange={onChange}
      test={testMal}
    />
  );
}
