'use client';

import { createContext, useContext, useEffect, useState } from 'react';

/** The signed-in user as the account pages need it (mirrors GET /api/auth/me). */
export type AccountMe = {
  id: number;
  username: string;
  email: string | null;
  displayName: string | null;
  role: 'admin' | 'user';
  avatarUrl: string | null;
  authSource: 'local' | 'oidc' | 'forward_auth';
  hasPassword: boolean;
  totpEnabledAt: number | null;
  soleAdmin: boolean;
  createdAt: number;
};

type Ctx = { me: AccountMe; patchMe: (patch: Partial<AccountMe>) => void };

const AccountMeContext = createContext<Ctx | null>(null);

/** Seeded by the server layout; pages patch it after a successful mutation. */
export function AccountMeProvider({
  me: initial,
  children,
}: {
  me: AccountMe;
  children: React.ReactNode;
}): React.JSX.Element {
  const [me, setMe] = useState(initial);
  // A router.refresh() re-renders the layout with fresh server data.
  useEffect(() => setMe(initial), [initial]);
  return (
    <AccountMeContext.Provider
      value={{ me, patchMe: (patch) => setMe((cur) => ({ ...cur, ...patch })) }}
    >
      {children}
    </AccountMeContext.Provider>
  );
}

export function useAccountMe(): Ctx {
  const ctx = useContext(AccountMeContext);
  if (ctx === null) throw new Error('useAccountMe must be used inside AccountMeProvider');
  return ctx;
}

/** Whether this account signs in with a local password (vs SSO / forward auth). */
export function isLocalAccount(me: AccountMe): boolean {
  return me.authSource === 'local' && me.hasPassword;
}

export function shownName(me: Pick<AccountMe, 'displayName' | 'username'>): string {
  return me.displayName?.trim() || me.username;
}
