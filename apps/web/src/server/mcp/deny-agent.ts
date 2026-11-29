import { NextResponse } from 'next/server';
import { getAgentContext } from '@/server/mcp/agent-context';

/**
 * Credential-minting routes are never available to AI agents. Returns a 403
 * response under an agent context, else null. Kept apart from agent-context.ts
 * so the worker bundle (which reaches agent-context via the audit recorder)
 * does not pull in next/server.
 */
export function denyIfAgent(): NextResponse | null {
  if (getAgentContext() === null) return null;
  return NextResponse.json({ message: 'Not available to AI agents' }, { status: 403 });
}
