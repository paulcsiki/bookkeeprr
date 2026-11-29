import type { Metadata } from 'next';
import { Logo } from '@bookkeeprr/ui';
import { parseAuthorizeQuery } from '@/lib/oauth-consent';
import { ConsentCard } from './ConsentCard';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Connect an AI agent - bookkeeprr',
  robots: { index: false, follow: false },
};

/**
 * OAuth consent page for MCP agents. Lives outside the app shell (like /login).
 * The proxy has already sent signed-out users to /login?next=... and users who
 * must change their password to /change-password before this renders.
 */
export default async function AuthorizePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<React.JSX.Element> {
  const query = parseAuthorizeQuery(await searchParams);
  return (
    <main className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-background px-4 py-12">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-[-10%] top-[-30%] h-[70%] bg-[radial-gradient(ellipse_at_50%_0%,color-mix(in_oklab,var(--color-primary)_16%,transparent),transparent_60%)]"
      />
      <div className="relative flex w-full max-w-[30rem] flex-col items-center gap-6">
        <Logo size={26} />
        <ConsentCard query={query} />
      </div>
    </main>
  );
}
