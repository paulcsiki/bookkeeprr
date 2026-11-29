import { z } from 'zod';
import { getAgentContext } from '@/server/mcp/agent-context';
import { defineTool, multiTool, op, simpleTool, toolList } from '@/server/mcp/define-tool';
import { ContentTypeSchema } from '@bookkeeprr/types';
import { MeProfilePatchBody } from '@/server/openapi/schemas/auth';
import { route } from '@/server/mcp/route-ref';
import { GET as listAgentsRoute } from '@/app/api/auth/me/agents/route';
import { DELETE as revokeAgentRoute } from '@/app/api/auth/me/agents/[id]/route';
import { PATCH as profilePatch } from '@/app/api/auth/me/profile/route';
import { GET as apiKeysGet } from '@/app/api/auth/me/api-keys/route';
import { DELETE as apiKeyDelete } from '@/app/api/auth/me/api-keys/[id]/route';
import { GET as sessionsGet } from '@/app/api/auth/sessions/route';
import { DELETE as sessionDelete } from '@/app/api/auth/sessions/[tokenPrefix]/route';
import { GET as progressListGet } from '@/app/api/reader/progress/route';
import {
  GET as progressGet,
  PUT as progressPut,
  DELETE as progressDelete,
} from '@/app/api/reader/progress/[readableKey]/route';
import { GET as peersGet } from '@/app/api/reader/progress/[readableKey]/peers/route';
import { GET as goalsGet, PUT as goalsPut } from '@/app/api/reader/goals/route';
import { GET as statsGet } from '@/app/api/reader/stats/route';
import { GET as paceGet } from '@/app/api/reader/stats/pace/route';
import { listActiveGrantsForUser } from '@/server/oauth/store';

const whoami = defineTool({
  name: 'whoami',
  title: 'Who am I',
  description:
    'Show which bookkeeprr user this agent acts as, its role, whether this connection has full or read-only access, and when the access grant expires.',
  input: z.object({}),
  routes: [],
  run: async () => {
    const agent = getAgentContext();
    if (agent === null) throw new Error('whoami: no agent context');
    const grant = (await listActiveGrantsForUser(agent.userId)).find((g) => g.id === agent.grantId);
    const out = {
      username: agent.username,
      role: agent.role,
      access: agent.access,
      clientName: agent.clientName,
      grantExpiresAt: grant?.expiresAt.toISOString() ?? null,
    };
    return { content: [{ type: 'text', text: JSON.stringify(out) }], structuredContent: out };
  },
});

const listAgents = simpleTool({
  name: 'list_agents',
  title: 'List agent connections',
  description:
    'List the active AI agent connections (OAuth sign-ins and manual tokens) for the current user, with access level, expiry and last use.',
  input: z.object({}),
  ref: route('GET', '/api/auth/me/agents', listAgentsRoute, { safe: true }),
});

const revokeAgent = simpleTool({
  name: 'revoke_agent',
  title: 'Revoke an agent connection',
  description:
    'Revoke one AI agent connection by id (from list_agents). The agent loses access immediately; revoking the connection in use ends this session.',
  input: z.object({ id: z.number().int().describe('Agent connection id from list_agents.') }),
  ref: route('DELETE', '/api/auth/me/agents/{id}', revokeAgentRoute),
  toInput: (a) => ({ params: { id: String(a.id) } }),
  destructive: true,
});

const readableKey = z
  .string()
  .describe(
    'Readable key: "page:file:<libraryFileId>" (ebook, comic, manga, novel) or "audio:vol:<volumeId>" (audiobook).',
  );

const getAccount = multiTool({
  name: 'get_account',
  title: 'Get account details',
  description:
    'Read the current user\'s account data. section "api_keys": personal API keys (name, prefix, dates - the secret is never returned); "sessions": signed-in web sessions (id is a session id prefix usable with manage_account_credentials).',
  selector: 'section',
  ops: {
    api_keys: op({
      schema: z.object({}),
      ref: route('GET', '/api/auth/me/api-keys', apiKeysGet, { safe: true }),
    }),
    sessions: op({
      schema: z.object({}),
      ref: route('GET', '/api/auth/sessions', sessionsGet, { safe: true }),
    }),
  },
});

const updateAccount = multiTool({
  name: 'update_account',
  title: 'Update account profile',
  description:
    'Change the current user\'s own account. action "update_profile": display name and email ("" clears).',
  selector: 'action',
  ops: {
    update_profile: op({
      schema: MeProfilePatchBody,
      ref: route('PATCH', '/api/auth/me/profile', profilePatch),
      toInput: (a) => ({ body: a }),
    }),
  },
  idempotent: true,
});

const manageAccountCredentials = multiTool({
  name: 'manage_account_credentials',
  title: 'Delete API keys or revoke sessions',
  description:
    'Remove access for the current user. action "delete_api_key": permanently delete a personal API key by id (from get_account api_keys); anything using it stops working. "revoke_session": sign out one web session by its id/prefix (from get_account sessions). Creating API keys is not available to agents.',
  selector: 'action',
  ops: {
    delete_api_key: op({
      schema: z.object({ id: z.number().int().describe('API key id.') }),
      ref: route('DELETE', '/api/auth/me/api-keys/{id}', apiKeyDelete),
      toInput: (a) => ({ params: { id: String(a.id) } }),
    }),
    revoke_session: op({
      schema: z.object({
        tokenPrefix: z.string().min(1).describe('Session id from get_account sessions.'),
      }),
      ref: route('DELETE', '/api/auth/sessions/{tokenPrefix}', sessionDelete),
      toInput: (a) => ({ params: { tokenPrefix: a.tokenPrefix } }),
    }),
  },
  destructive: true,
});

const getReading = multiTool({
  name: 'get_reading',
  title: 'Get reading progress, goals and stats',
  description:
    'Read the current user\'s reading data. section "continue": up to 50 in-progress readables; "progress": saved position for one readableKey; "peers": the same readable on other devices (needs selfDeviceId); "goals": yearly/weekly/streak goals with books finished this year; "stats": last 7 days of reading time, streak and pace; "pace": 14-day average pages (or audio minutes) per active day.',
  selector: 'section',
  ops: {
    continue: op({
      schema: z.object({}),
      ref: route('GET', '/api/reader/progress', progressListGet, { safe: true }),
    }),
    progress: op({
      schema: z.object({ readableKey }),
      ref: route('GET', '/api/reader/progress/{readableKey}', progressGet, { safe: true }),
      toInput: (a) => ({ params: { readableKey: a.readableKey } }),
    }),
    peers: op({
      schema: z.object({
        readableKey,
        selfDeviceId: z.string().min(1).describe('The calling device id; its own row is omitted.'),
      }),
      ref: route('GET', '/api/reader/progress/{readableKey}/peers', peersGet, { safe: true }),
      toInput: (a) => ({
        params: { readableKey: a.readableKey },
        query: { selfDeviceId: a.selfDeviceId },
      }),
    }),
    goals: op({
      schema: z.object({}),
      ref: route('GET', '/api/reader/goals', goalsGet, { safe: true }),
    }),
    stats: op({
      schema: z.object({}),
      ref: route('GET', '/api/reader/stats', statsGet, { safe: true }),
    }),
    pace: op({
      schema: z.object({}),
      ref: route('GET', '/api/reader/stats/pace', paceGet, { safe: true }),
    }),
  },
});

const updateReading = multiTool({
  name: 'update_reading',
  title: 'Set reading progress or goals',
  description:
    'Write the current user\'s reading data. action "set_progress": save a position (0 to 1) for a readableKey of a series (reaching 1 marks it finished, marks the volume\'s chapters read and may queue the next volume); "set_goals": set yearlyBooks, weeklyMinutes, streakDays (null clears, omitted keeps).',
  selector: 'action',
  ops: {
    set_progress: op({
      schema: z.object({
        readableKey,
        position: z.number().min(0).max(1),
        seriesId: z.number().int().positive(),
        contentType: ContentTypeSchema,
        volumeId: z.number().int().positive().nullable().optional(),
        libraryFileId: z.number().int().positive().nullable().optional(),
        locator: z.unknown().optional().describe('Reader-specific resume locator; usually omit.'),
        deviceId: z.string().max(128).nullable().optional(),
        deviceName: z.string().max(256).nullable().optional(),
      }),
      ref: route('PUT', '/api/reader/progress/{readableKey}', progressPut),
      toInput: ({ readableKey: key, ...body }) => ({ params: { readableKey: key }, body }),
    }),
    set_goals: op({
      schema: z.object({
        yearlyBooks: z.number().int().min(0).nullable().optional(),
        weeklyMinutes: z.number().int().min(0).nullable().optional(),
        streakDays: z.number().int().min(0).nullable().optional(),
      }),
      ref: route('PUT', '/api/reader/goals', goalsPut),
      toInput: (a) => ({ body: a }),
    }),
  },
  idempotent: true,
});

const deleteReadingProgress = simpleTool({
  name: 'delete_reading_progress',
  title: 'Delete reading progress',
  description:
    "Delete the current user's saved reading position for one readableKey (the book is treated as unread). Files are not touched.",
  input: z.object({ readableKey }),
  ref: route('DELETE', '/api/reader/progress/{readableKey}', progressDelete),
  toInput: (a) => ({ params: { readableKey: a.readableKey } }),
  destructive: true,
});

export const ACCOUNT_TOOLS = toolList(
  whoami,
  listAgents,
  revokeAgent,
  getAccount,
  updateAccount,
  manageAccountCredentials,
  getReading,
  updateReading,
  deleteReadingProgress,
);
