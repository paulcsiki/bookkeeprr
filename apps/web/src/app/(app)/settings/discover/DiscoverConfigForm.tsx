'use client';

import { Check, Flame } from 'lucide-react';
import { CardBody, SettingsCard } from '@/components/settings/ui';
import { cn } from '@/lib/utils';
import { sendJson } from '../metadata/api';

export type TrendingSource = 'anilist' | 'mal';

export function saveDiscover(trendingSource: TrendingSource): Promise<void> {
  return sendJson('/api/settings/discover', 'PUT', { trendingSource });
}

const OPTIONS: { v: TrendingSource; title: string; desc: React.ReactNode }[] = [
  {
    v: 'anilist',
    title: 'AniList trending',
    desc: (
      <>
        What&rsquo;s hot right now via AniList&rsquo;s{' '}
        <span className="font-mono">TRENDING_DESC</span> sort.
      </>
    ),
  },
  { v: 'mal', title: 'MyAnimeList popularity', desc: 'MyAnimeList’s all-time popularity ranking.' },
];

/** Which provider fills the Discover "Trending now" rail. MAL needs a stored Client ID. */
export function DiscoverCard({
  value,
  onChange,
  malConfigured,
}: {
  value: TrendingSource;
  onChange: (v: TrendingSource) => void;
  malConfigured: boolean;
}): React.JSX.Element {
  return (
    <SettingsCard
      id="discover"
      icon={Flame}
      title="Discover trending list"
      desc="Which source fills the manga Trending now rail in Discover."
    >
      <CardBody>
        <div role="radiogroup" aria-label="Trending source" className="grid gap-3 md:grid-cols-2">
          {OPTIONS.map((o) => {
            const on = value === o.v;
            const disabled = o.v === 'mal' && !malConfigured;
            return (
              <button
                key={o.v}
                id={`trending-${o.v}`}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={disabled}
                onClick={() => onChange(o.v)}
                className={cn(
                  'flex items-start gap-3 rounded-xl border p-4 text-left transition disabled:cursor-not-allowed disabled:opacity-50',
                  on ? 'border-primary bg-elevated' : 'border-border hover:bg-hover',
                )}
              >
                <span
                  className={cn(
                    'mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full border',
                    on
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-input bg-sunken',
                  )}
                  aria-hidden
                >
                  {on && <Check className="size-3" strokeWidth={3.5} />}
                </span>
                <span className="min-w-0">
                  <span className="block text-[14.5px] font-medium text-foreground">{o.title}</span>
                  <span className="mt-0.5 block text-[13px] leading-relaxed text-muted-foreground">
                    {disabled ? 'Needs a MyAnimeList Client ID.' : o.desc}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        {!malConfigured && (
          <p className="mt-3 text-[12.5px] text-muted-foreground">
            <a href="#mal" className="font-medium text-primary hover:underline">
              Configure MyAnimeList
            </a>{' '}
            to use its popularity ranking.
          </p>
        )}
      </CardBody>
    </SettingsCard>
  );
}
