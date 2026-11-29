import { McpServer, type CallToolResult } from '@modelcontextprotocol/server';
import type { z } from 'zod';
import pkg from '../../../package.json';
import { logger } from '@/server/logger';
import { runAsAgent, type AgentContext } from '@/server/mcp/agent-context';
import { isReadOnlyTool, makeToolCall, type ToolDef } from '@/server/mcp/define-tool';
import { ALL_TOOLS } from '@/server/mcp/tools';

const INSTRUCTIONS =
  'bookkeeprr manages a library of manga, comics, light novels, ebooks and audiobooks. ' +
  'Each series has a content type, and metadata, releases and file handling differ per type. ' +
  'The typical flow is: search for a title, add it as a series, review its releases, grab a ' +
  'release, then follow it in downloads. You act as the signed-in user with their permissions. ' +
  'Tools marked destructive delete or overwrite data: confirm with the user before calling them.';

/** Whether this agent may see and call `t`. */
function visibleTo(t: ToolDef<z.ZodObject>, agent: AgentContext): boolean {
  if (t.adminOnly === true && agent.role !== 'admin') return false;
  if (agent.access === 'read' && !isReadOnlyTool(t)) return false;
  return true;
}

function errorResult(text: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text }] };
}

/** A fresh MCP server exposing the tools this agent may use. */
export function buildMcpServer(agent: AgentContext): McpServer {
  const server = new McpServer(
    { name: 'bookkeeprr', version: pkg.version },
    { instructions: INSTRUCTIONS },
  );
  for (const t of ALL_TOOLS) {
    if (!visibleTo(t, agent)) continue;
    const call = makeToolCall(t);
    server.registerTool(
      t.name,
      {
        title: t.title,
        description: t.description,
        inputSchema: t.input,
        annotations: {
          title: t.title,
          readOnlyHint: isReadOnlyTool(t),
          destructiveHint: t.destructive ?? false,
          idempotentHint: t.idempotent ?? false,
          openWorldHint: false,
        },
      },
      async (args: unknown) => {
        try {
          return await runAsAgent(agent, () => t.run(args as z.infer<typeof t.input>, call));
        } catch (err) {
          logger().error({ err, tool: t.name, grantId: agent.grantId }, 'mcp tool failed');
          return errorResult(`Tool ${t.name} failed unexpectedly`);
        }
      },
    );
  }
  return server;
}
