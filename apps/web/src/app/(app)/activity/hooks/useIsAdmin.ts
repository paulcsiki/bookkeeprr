'use client';

import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api-fetch';

/**
 * True once the signed-in user is known to be an admin. Every download
 * control on the Activity page is admin-only on the server, so members (and
 * the brief moment before the role is known) see no controls.
 */
export function useIsAdmin(): boolean {
  const me = useQuery<{ role: 'admin' | 'user' } | null>({
    queryKey: ['auth-me-role'],
    staleTime: 60_000,
    queryFn: async () => {
      const r = await apiFetch('/api/auth/me');
      if (!r.ok) return null;
      return ((await r.json()) as { user: { role: 'admin' | 'user' } | null }).user;
    },
  });
  return me.data?.role === 'admin';
}
