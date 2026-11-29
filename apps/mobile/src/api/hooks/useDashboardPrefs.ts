import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import { DashboardPrefs, keepUnknownWidgets } from '@/api/schemas';

/** Fetch the user's dashboard widget prefs (order + enabled), shared with web. */
export function useDashboardPrefs() {
  const { state, signOut } = useAuth();
  return useQuery({
    enabled: state.status === 'authenticated',
    queryKey: ['dashboard-prefs'],
    queryFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      return DashboardPrefs.parse(await client.get('/api/dashboard/prefs'));
    },
  });
}

/** Persist the full prefs (the API validates a complete order + enabled map). */
export function useSetDashboardPrefs() {
  const { state, signOut } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (prefs: DashboardPrefs) => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      // Widgets a newer server added stay in the order (it needs every id).
      const body = keepUnknownWidgets(prefs, qc.getQueryData<DashboardPrefs>(['dashboard-prefs']));
      return DashboardPrefs.parse(await client.put('/api/dashboard/prefs', body));
    },
    // Optimistic: the Home re-orders immediately; a failure restores the
    // previous prefs. The server's merged copy wins once it answers.
    onMutate: async (prefs) => {
      await qc.cancelQueries({ queryKey: ['dashboard-prefs'] });
      const previous = qc.getQueryData<DashboardPrefs>(['dashboard-prefs']);
      qc.setQueryData(['dashboard-prefs'], keepUnknownWidgets(prefs, previous));
      return { previous };
    },
    onError: (_err, _prefs, ctx) => {
      if (ctx?.previous) qc.setQueryData(['dashboard-prefs'], ctx.previous);
    },
    onSuccess: (next) => {
      qc.setQueryData(['dashboard-prefs'], next);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['dashboard-prefs'] });
    },
  });
}
