'use client';

import { BookOpen } from 'lucide-react';
import { KeyedSourceCard } from '../metadata/KeyedSourceCard';
import { sendJson } from '../metadata/api';

/** '' keeps the stored key (the API has no clear). */
export function saveComicVine(apiKey: string): Promise<void> {
  return sendJson('/api/settings/comicvine', 'PUT', { apiKey });
}

/** Blank falls back to the stored key server-side. */
export function testComicVine(apiKey: string): Promise<void> {
  return sendJson('/api/comicvine/test-connection', 'POST', { apiKey });
}

export function ComicVineCard({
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
      id="comicvine"
      icon={BookOpen}
      title="ComicVine"
      desc="Comic series, issues and covers. Comic metadata lookups are skipped until a key is set."
      how={
        <>
          Free key at{' '}
          <a
            href="https://comicvine.gamespot.com/api/"
            className="font-medium text-primary hover:underline"
            target="_blank"
            rel="noopener noreferrer"
          >
            comicvine.gamespot.com/api
          </a>
          .
        </>
      }
      secretLabel="API key"
      inputId="comicvine-api-key"
      stored={stored}
      value={value}
      onChange={onChange}
      test={testComicVine}
    />
  );
}
