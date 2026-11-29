export type SetupStep = {
  kind: 'command' | 'config' | 'text';
  text: string;
  language?: 'shell' | 'toml' | 'yaml' | 'json';
};

export type ClientSetup = {
  id: 'claude-code' | 'claude-ai' | 'codex' | 'openclaw' | 'hermes';
  name: string;
  steps: SetupStep[];
  headless?: SetupStep[];
};

const TOKEN = '<token>';

/**
 * Per-client connection instructions for the MCP endpoint at `mcpUrl`.
 * Headless variants use a manual token (`bkm_...`) in place of the browser
 * sign-in.
 */
export function buildSetupSnippets(mcpUrl: string): ClientSetup[] {
  return [
    {
      // https://code.claude.com/docs/en/mcp
      id: 'claude-code',
      name: 'Claude Code',
      steps: [
        {
          kind: 'command',
          language: 'shell',
          text: `claude mcp add --transport http bookkeeprr ${mcpUrl}`,
        },
        {
          kind: 'text',
          text: 'Then run /mcp inside Claude Code and sign in when the browser opens.',
        },
      ],
      headless: [
        {
          kind: 'command',
          language: 'shell',
          text: `claude mcp add --transport http bookkeeprr ${mcpUrl} --header "Authorization: Bearer ${TOKEN}"`,
        },
      ],
    },
    {
      // claude.ai custom connectors (Settings > Connectors):
      // https://support.claude.com/en/articles/11175166
      id: 'claude-ai',
      name: 'claude.ai',
      steps: [
        { kind: 'text', text: 'Open Settings, then Connectors, then Add custom connector.' },
        { kind: 'text', text: `Paste ${mcpUrl} as the server URL and sign in when asked.` },
      ],
    },
    {
      // https://learn.chatgpt.com/docs/extend/mcp?surface=cli (OAuth is the default for url
      // servers; bearer_token_env_var names an environment variable holding the token)
      id: 'codex',
      name: 'Codex',
      steps: [
        { kind: 'command', language: 'shell', text: `codex mcp add bookkeeprr --url ${mcpUrl}` },
        { kind: 'command', language: 'shell', text: 'codex mcp login bookkeeprr' },
      ],
      headless: [
        {
          kind: 'text',
          text: 'Export the token, then add this to ~/.codex/config.toml (no login needed):',
        },
        { kind: 'command', language: 'shell', text: `export BOOKKEEPRR_MCP_TOKEN=${TOKEN}` },
        {
          kind: 'config',
          language: 'toml',
          text: `[mcp_servers.bookkeeprr]\nurl = "${mcpUrl}"\nbearer_token_env_var = "BOOKKEEPRR_MCP_TOKEN"`,
        },
      ],
    },
    {
      // https://docs.openclaw.ai/cli/mcp/registry and https://docs.openclaw.ai/cli/mcp/transports
      // Static Authorization headers are ignored while auth is "oauth", so the headless
      // variant omits it.
      id: 'openclaw',
      name: 'OpenClaw',
      steps: [
        { kind: 'text', text: 'Stop the OpenClaw Gateway first (config writes need it stopped).' },
        {
          kind: 'command',
          language: 'shell',
          text: `openclaw mcp add bookkeeprr --url ${mcpUrl} --transport streamable-http --auth oauth`,
        },
        { kind: 'command', language: 'shell', text: 'openclaw mcp login bookkeeprr' },
      ],
      headless: [
        {
          kind: 'command',
          language: 'shell',
          text: `openclaw mcp set bookkeeprr '${JSON.stringify({ url: mcpUrl, transport: 'streamable-http', headers: { Authorization: `Bearer ${TOKEN}` } })}'`,
        },
      ],
    },
    {
      // https://hermes-agent.nousresearch.com/docs/reference/cli-commands
      // YAML form: https://hermes-agent.nousresearch.com/docs/user-guide/features/mcp
      id: 'hermes',
      name: 'Hermes',
      steps: [
        {
          kind: 'command',
          language: 'shell',
          text: `hermes mcp add bookkeeprr --url ${mcpUrl} --auth oauth`,
        },
        { kind: 'text', text: 'If the browser did not open, run:' },
        { kind: 'command', language: 'shell', text: 'hermes mcp login bookkeeprr' },
        { kind: 'text', text: 'In a running session, run /reload-mcp to pick up the change.' },
      ],
      headless: [
        { kind: 'text', text: 'Add this to ~/.hermes/config.yaml, then run /reload-mcp.' },
        {
          kind: 'config',
          language: 'yaml',
          text: `mcp_servers:\n  bookkeeprr:\n    url: "${mcpUrl}"\n    headers:\n      Authorization: "Bearer ${TOKEN}"`,
        },
      ],
    },
  ];
}
