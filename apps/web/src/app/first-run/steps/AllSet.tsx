'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Check,
  Compass,
  FolderSearch,
  KeyRound,
  Smartphone,
  type LucideIcon,
} from 'lucide-react';
import { MobileAppDialog } from '@/components/shell/MobileAppDialog';

type NextCard = {
  icon: LucideIcon;
  title: string;
  desc: string;
  cta: string;
  href?: string;
};

const CARDS: NextCard[] = [
  {
    icon: Compass,
    title: 'Add your first series',
    desc: 'Find manga, comics, books or audiobooks in Discover.',
    cta: 'Open Discover',
    href: '/discover',
  },
  {
    icon: FolderSearch,
    title: 'Bring in what you already have',
    desc: 'Scan a folder and match it to series.',
    cta: 'Import from disk',
    href: '/library/import',
  },
  {
    icon: Smartphone,
    title: 'Get the mobile app',
    desc: 'Read and listen on your phone, synced.',
    cta: 'Connect a phone',
  },
  {
    icon: KeyRound,
    title: 'Add metadata keys',
    desc: 'ComicVine and Google Books need free keys for best results.',
    cta: 'Metadata sources',
    href: '/settings/comicvine',
  },
];

const cardCls =
  'group flex items-start gap-4 rounded-2xl border border-border bg-card p-5 text-left transition hover:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export function AllSet({ name }: { name: string | null }): React.JSX.Element {
  const [phoneOpen, setPhoneOpen] = useState(false);
  return (
    <div className="mx-auto w-full max-w-[880px] text-center">
      <span className="mx-auto grid size-16 place-items-center rounded-2xl bg-[var(--color-ok)] text-[var(--color-status-foreground)]">
        <Check className="size-8" strokeWidth={3} aria-hidden />
      </span>
      <h1 className="mt-5 font-display text-[30px] font-semibold tracking-[-0.02em] md:text-[36px]">
        {name ? `You're all set, ${name}` : "You're all set"}
      </h1>
      <p className="mt-2 text-[16px] text-muted-foreground">
        bookkeeprr is running. Here&apos;s a good way to start.
      </p>
      <div className="mt-8 grid gap-3 text-left sm:grid-cols-2">
        {CARDS.map(({ icon: Icon, title, desc, cta, href }) => {
          const inner = (
            <>
              <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-border bg-[var(--color-elevated)] text-primary">
                <Icon className="size-5" aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="block text-[15.5px] font-semibold">{title}</span>
                <span className="mt-0.5 block text-[13.5px] text-muted-foreground">{desc}</span>
                <span className="mt-2 inline-flex items-center gap-1 text-[13px] font-medium text-primary">
                  {cta}
                  <ArrowRight
                    className="size-3.5 transition group-hover:translate-x-0.5"
                    aria-hidden
                  />
                </span>
              </span>
            </>
          );
          return href ? (
            <Link key={title} href={href} className={cardCls}>
              {inner}
            </Link>
          ) : (
            <button
              key={title}
              type="button"
              className={cardCls}
              onClick={() => setPhoneOpen(true)}
            >
              {inner}
            </button>
          );
        })}
      </div>
      <Link
        href="/"
        className="mt-8 inline-flex h-11 items-center gap-2 rounded-xl bg-primary px-6 text-[15px] font-semibold text-primary-foreground transition hover:bg-primary/90"
      >
        Go to the dashboard <ArrowRight className="size-4" aria-hidden />
      </Link>
      <MobileAppDialog open={phoneOpen} onOpenChange={setPhoneOpen} />
    </div>
  );
}
