import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { useAuth } from '@/auth/AuthContext';
import { ApiError, createApiClient } from '@/api/client';

export const JobListItem = z.object({
  id: z.number(),
  kind: z.string(),
  // 'pending' | 'running' | 'completed' | 'failed' | 'interrupted' | 'cancelled'
  status: z.string(),
  scheduledFor: z.string(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  error: z.string().nullable(),
  attempt: z.number(),
});
export type JobListItem = z.infer<typeof JobListItem>;

export const JobsListResponse = z.object({ jobs: z.array(JobListItem) });

/**
 * Recent background tasks for the Activity "Tasks" view (`GET /api/jobs`,
 * admin only). `enabled` is false for members. Polls while the view is open;
 * stops for good on a 404 (an older server without the route).
 */
export function useJobs(enabled: boolean) {
  const { state, signOut } = useAuth();
  return useQuery({
    enabled: enabled && state.status === 'authenticated',
    queryKey: ['jobs'],
    queryFn: async () => {
      if (state.status !== 'authenticated') throw new Error('unauthenticated');
      const client = createApiClient(state.creds, { onAuthFail: () => signOut() });
      return JobsListResponse.parse(await client.get('/api/jobs')).jobs;
    },
    refetchInterval: (query) =>
      query.state.error instanceof ApiError && query.state.error.status === 404 ? false : 5_000,
    refetchIntervalInBackground: false,
    retry: false,
  });
}
