// Hooks for the personal pages under Settings > You: API keys, AI agents and
// notification preferences. All accept the phone's Bearer token (a personal API
// key or an agent cannot create or revoke these, which the server enforces).

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthContext';
import { createApiClient } from '@/api/client';
import {
  AgentsResponse,
  ManualTokenCreated,
  McpSetupInfo,
  NotificationPrefsResponse,
  PersonalApiKeyCreated,
  PersonalApiKeysResponse,
  type AgentAccess,
  type NotificationPrefs,
} from '@/api/schemas';

function useClient() {
  const { state, signOut } = useAuth();
  const authed = state.status === 'authenticated';
  const client = () => {
    if (state.status !== 'authenticated') throw new Error('unauthenticated');
    return createApiClient(state.creds, { onAuthFail: () => signOut() });
  };
  return { authed, client };
}

// ── API keys ────────────────────────────────────────────────────────────────

export const API_KEYS_KEY = ['personal-api-keys'] as const;

export function usePersonalApiKeys() {
  const { authed, client } = useClient();
  return useQuery({
    enabled: authed,
    queryKey: API_KEYS_KEY,
    queryFn: async () =>
      PersonalApiKeysResponse.parse(await client().get('/api/auth/me/api-keys')).keys,
  });
}

export function useCreatePersonalApiKey() {
  const { client } = useClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (name: string) =>
      PersonalApiKeyCreated.parse(await client().post('/api/auth/me/api-keys', { name })),
    onSuccess: () => void qc.invalidateQueries({ queryKey: API_KEYS_KEY }),
  });
}

export function useRevokePersonalApiKey() {
  const { client } = useClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      await client().delete(`/api/auth/me/api-keys/${id}`);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: API_KEYS_KEY }),
  });
}

// ── AI agents ───────────────────────────────────────────────────────────────

export const AGENTS_KEY = ['personal-agents'] as const;

export function useAgents() {
  const { authed, client } = useClient();
  return useQuery({
    enabled: authed,
    queryKey: AGENTS_KEY,
    queryFn: async () => AgentsResponse.parse(await client().get('/api/auth/me/agents')).agents,
  });
}

/** The address an assistant adds to its MCP settings. */
export function useMcpUrl() {
  const { authed, client } = useClient();
  return useQuery({
    enabled: authed,
    queryKey: ['mcp-setup-info'],
    queryFn: async () => McpSetupInfo.parse(await client().get('/api/mcp/setup-info')).mcpUrl,
    staleTime: 10 * 60_000,
  });
}

export function useRevokeAgent() {
  const { client } = useClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      await client().delete(`/api/auth/me/agents/${id}`);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: AGENTS_KEY }),
  });
}

export function useCreateManualToken() {
  const { client } = useClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: { name: string; days: 7 | 30 | 90; access: AgentAccess }) =>
      ManualTokenCreated.parse(await client().post('/api/auth/me/agents/manual-token', body)),
    onSuccess: () => void qc.invalidateQueries({ queryKey: AGENTS_KEY }),
  });
}

// ── Notification preferences ────────────────────────────────────────────────

export const NOTIFICATION_PREFS_KEY = ['personal-notification-prefs'] as const;

export function useNotificationPrefs() {
  const { authed, client } = useClient();
  return useQuery({
    enabled: authed,
    queryKey: NOTIFICATION_PREFS_KEY,
    queryFn: async () =>
      NotificationPrefsResponse.parse(await client().get('/api/auth/me/notifications')).prefs,
  });
}

/** Patch one preference; the switch flips at once and reverts if the server refuses. */
export function usePatchNotificationPrefs() {
  const { client } = useClient();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (patch: Partial<Omit<NotificationPrefs, 'channel'>>) =>
      NotificationPrefsResponse.parse(await client().patch('/api/auth/me/notifications', patch))
        .prefs,
    onMutate: async (patch) => {
      await qc.cancelQueries({ queryKey: NOTIFICATION_PREFS_KEY });
      const prev = qc.getQueryData<NotificationPrefs>(NOTIFICATION_PREFS_KEY);
      if (prev) qc.setQueryData(NOTIFICATION_PREFS_KEY, { ...prev, ...patch });
      return { prev };
    },
    onError: (_e, _p, ctx) => {
      if (ctx?.prev) qc.setQueryData(NOTIFICATION_PREFS_KEY, ctx.prev);
    },
    onSuccess: (prefs) => qc.setQueryData(NOTIFICATION_PREFS_KEY, prefs),
  });
}
