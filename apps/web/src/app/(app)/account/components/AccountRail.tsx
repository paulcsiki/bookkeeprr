'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Avatar } from '@bookkeeprr/ui';
import { cn } from '@/lib/utils';
import { ACCOUNT_NAV } from '@/components/shell/account-nav';
import { selfAvatarEmail, selfAvatarVariant } from '@/lib/self-avatar';
import { isLocalAccount, shownName, useAccountMe } from '../account-me';

/**
 * Account navigation. At `lg+` a sticky rail: the user card, then one link per
 * section (a warn dot flags Sign-in & security while two-factor is off). Below
 * `lg` a native select takes its place above the page.
 */
export function AccountRail(): React.JSX.Element {
  const { me } = useAccountMe();
  const pathname = usePathname() ?? '';
  const router = useRouter();
  const name = shownName(me);
  const tfaOff = isLocalAccount(me) && me.totpEnabledAt === null;
  const current = ACCOUNT_NAV.find((i) => pathname.startsWith(i.href))?.href ?? '';

  return (
    <>
      <nav
        aria-label="Account sections"
        className="sticky top-2 hidden h-fit w-[264px] shrink-0 lg:block"
      >
        <div className="mb-4 flex items-center gap-3 rounded-2xl border border-border bg-card p-3">
          <Avatar
            email={selfAvatarEmail(me)}
            name={name}
            size={40}
            avatarUrl={me.avatarUrl}
            variant={selfAvatarVariant(me)}
          />
          <div className="min-w-0">
            <div className="truncate text-[14.5px] font-semibold text-foreground">{name}</div>
            <div className="truncate font-mono text-[11.5px] text-muted-foreground">
              {me.username} · {me.role}
            </div>
          </div>
        </div>
        {ACCOUNT_NAV.map(({ href, label, icon: Icon }) => {
          const active = current === href;
          const hint = href === '/account/security' && tfaOff && !active;
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex h-10 w-full items-center gap-3 rounded-xl px-3 text-left text-[14.5px] transition-colors',
                active
                  ? 'bg-primary font-semibold text-primary-foreground'
                  : 'font-medium text-muted-foreground hover:bg-[var(--color-hover)] hover:text-foreground',
              )}
            >
              <Icon className="size-[17px] shrink-0" aria-hidden />
              <span className="flex-1 truncate">{label}</span>
              {hint && (
                <span
                  title="Two-factor is off"
                  aria-label="Two-factor is off"
                  role="img"
                  className="size-2 rounded-full bg-[var(--color-warn)]"
                />
              )}
            </Link>
          );
        })}
      </nav>
      <div className="mb-5 w-full lg:hidden">
        <select
          value={current}
          onChange={(e) => router.push(e.target.value)}
          aria-label="Account page"
          className="h-11 w-full rounded-xl border border-border bg-[var(--color-elevated)] px-3 text-[15px] font-medium text-foreground"
        >
          {ACCOUNT_NAV.map((i) => (
            <option key={i.href} value={i.href}>
              {i.label}
            </option>
          ))}
        </select>
      </div>
    </>
  );
}
