'use client';

import { Download, HardDrive, UserRound, type LucideIcon } from 'lucide-react';
import { ContentTypePill } from '@bookkeeprr/ui';
import { StepEyebrow } from '../primitives';

const NEXT: [LucideIcon, string, string][] = [
  [UserRound, 'Create your admin account', 'You can invite others later.'],
  [HardDrive, 'Check where files go', 'We make sure the library folder is writable.'],
  [
    Download,
    'Connect a download client',
    'qBittorrent for torrents, Suwayomi for online chapters.',
  ],
];

export function WelcomeStep(): React.JSX.Element {
  return (
    <div className="max-w-[560px]">
      <StepEyebrow n={1} />
      <h1 className="mt-2 font-display text-[30px] font-semibold leading-tight tracking-[-0.02em] md:text-[34px]">
        Let&apos;s set up your library
      </h1>
      <p className="mt-3 text-[16px] leading-relaxed text-muted-foreground">
        bookkeeprr finds, downloads and organises manga, comics, light novels, ebooks and
        audiobooks, then lets you read and listen anywhere. Setup takes about three minutes.
      </p>
      <ul className="mt-7 flex flex-col gap-3">
        {NEXT.map(([Icon, title, desc]) => (
          <li
            key={title}
            className="flex items-start gap-3.5 rounded-xl border border-border bg-[var(--color-elevated)] p-3.5"
          >
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-card text-primary">
              <Icon className="size-[18px]" aria-hidden />
            </span>
            <span className="min-w-0">
              <span className="block text-[14.5px] font-semibold">{title}</span>
              <span className="block text-[13px] text-muted-foreground">{desc}</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-6 flex flex-wrap gap-1.5">
        <ContentTypePill type="manga" />
        <ContentTypePill type="comic" />
        <ContentTypePill type="light_novel" />
        <ContentTypePill type="ebook" />
        <ContentTypePill type="audiobook" />
      </div>
    </div>
  );
}
