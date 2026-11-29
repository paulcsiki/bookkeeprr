import type { AnyTool } from '@/server/mcp/define-tool';
import { ACCOUNT_TOOLS } from '@/server/mcp/tools/account';
import { ACQUISITION_TOOLS } from '@/server/mcp/tools/acquisition';
import { ADMIN_TOOLS } from '@/server/mcp/tools/admin';
import { CONFIG_TOOLS } from '@/server/mcp/tools/config';
import { LIBRARY_TOOLS } from '@/server/mcp/tools/library';

/** Every MCP tool; each tool module contributes its array. */
export const ALL_TOOLS: AnyTool[] = [
  ...ACCOUNT_TOOLS,
  ...LIBRARY_TOOLS,
  ...ACQUISITION_TOOLS,
  ...CONFIG_TOOLS,
  ...ADMIN_TOOLS,
];
