import { AsyncLocalStorage } from 'node:async_hooks';
import type { OauthAccess } from '@/server/oauth/store';

/**
 * Identity of an MCP agent acting on behalf of a user. MCP tools invoke the
 * real API route handlers in-process inside `runAsAgent`, and every identity
 * resolver (authenticateRequest, requireAdmin, auditActor, ...) treats the
 * agent as its user while the context is set.
 *
 * The context lives only in AsyncLocalStorage: it can never be derived from
 * request headers, cookies or anything else a caller controls.
 */
export type AgentContext = {
  userId: number;
  role: 'admin' | 'user';
  username: string;
  grantId: number;
  access: OauthAccess;
  clientName: string;
  /** The server's resolved public origin; base URL for synthetic requests. */
  publicOrigin: string;
};

const storage = new AsyncLocalStorage<AgentContext>();

export function runAsAgent<T>(ctx: AgentContext, fn: () => Promise<T>): Promise<T> {
  return storage.run(ctx, fn);
}

export function getAgentContext(): AgentContext | null {
  return storage.getStore() ?? null;
}

/**
 * Run `fn` with no agent context. Use at every fire-and-forget launch point
 * (background job kicks) reachable from a request: async work started inside
 * an agent call otherwise inherits the context, and unrelated background
 * audit rows would be attributed to the agent.
 */
export function runOutsideAgent<T>(fn: () => T): T {
  return storage.exit(fn);
}
