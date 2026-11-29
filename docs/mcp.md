# Connecting AI agents (MCP)

bookkeeprr includes a [Model Context Protocol](https://modelcontextprotocol.io) (MCP) server, so an AI agent such as Claude Code, claude.ai, Codex, OpenClaw or Hermes can work with your library for you: search the library, find and add new titles, grab releases, watch downloads and imports, and configure the server.

The agent acts as the user who approved it, with the same role and permissions, for a limited time you choose. Nothing extra needs to be installed: the MCP server is part of the web app.

Open **Account, AI agents** in the web app for ready-to-copy setup steps for each client (with your server's MCP URL filled in), the list of agents you have connected, and headless tokens.

## The MCP URL

```
https://<your-server>/api/mcp
```

Use the address you open bookkeeprr at in your browser, followed by `/api/mcp`. That URL is all a client needs. On first use the client opens your browser, you sign in to bookkeeprr (with any sign-in method you normally use) and approve the agent.

The endpoint uses the Streamable HTTP transport and standard OAuth 2.1 (dynamic client registration, authorization code with PKCE, refresh tokens), so any MCP client that supports remote servers with OAuth should work.

## Approving an agent

When an agent connects, bookkeeprr shows an approval page with the agent's name (as the agent reported it, so it is unverified) and the host it will return to. You pick:

- **Duration:** 7, 30 or 90 days. The connection ends at that date and cannot be extended; when it expires the agent asks you to approve it again.
- **Access:**
  - **Full access** - the agent can do anything you can, including deleting series and files and changing settings.
  - **Read-only** - the agent can look but not change anything. Tools that change data are not offered to it at all, and the server refuses them if it tries.

Admin-only tools (user management, server configuration) are only offered to agents approved by an admin, and disappear if that user stops being an admin.

### Disconnecting agents

- Revoke a single agent under **Account, AI agents**: each connected agent has a **Revoke** button. The API equivalent is `DELETE /api/auth/me/agents/{id}` (`GET /api/auth/me/agents` lists them).
- Changing your password, or an admin resetting it, disconnects every agent you approved.
- **Log out everywhere** also disconnects every agent you approved.
- Disabling or deleting a user disconnects their agents immediately.

### What agents cannot do

Agents can configure most of the server, but they never get a credential that outlives their approval, and they cannot decide who signs in or who is an admin. An agent cannot:

- create personal API keys or agent tokens, or pair a mobile device,
- reveal or change the system API key,
- change the OIDC single sign-on settings (agents can read them, but not change or test them),
- change any forward-auth (reverse-proxy sign-in) setting,
- create, promote, demote, disable, re-enable, delete, unlock or reset the password of any admin account, its own user's included.

Do these in the web UI or the mobile app, signed in as an admin. The same limits apply to personal API keys.

An admin's agent can create, disable and delete members (non-admin users), but users it creates or whose password it resets must change their password at first sign-in. Actions an agent takes appear in the audit log under the user who approved it.

### Limits and residual risk

An admin agent with Full access holds a lot of power. It can create members (who must change their password at first sign-in) and reset members' passwords, so a misbehaving agent could still add or take over member accounts and change server settings. It cannot touch admin accounts or the sign-in settings (OIDC and forward-auth), so it cannot give itself lasting admin access or point sign-in somewhere else. Only approve Full access for agents you trust, prefer Read-only where it is enough, and keep durations short.

## Client setup

Replace `https://<your-server>` with your bookkeeprr address in every example.

### Claude Code

([docs](https://code.claude.com/docs/en/mcp))

```sh
claude mcp add --transport http bookkeeprr https://<your-server>/api/mcp
```

Then run `/mcp` inside Claude Code and sign in when the browser opens.

### claude.ai

([docs](https://support.claude.com/en/articles/11175166))

1. Open **Settings → Connectors → Add custom connector**.
2. Paste `https://<your-server>/api/mcp` as the server URL and sign in when asked.

claude.ai connects from Anthropic's servers, so your bookkeeprr must be reachable from the internet over https for this client.

### Codex

([docs](https://learn.chatgpt.com/docs/extend/mcp?surface=cli))

```sh
codex mcp add bookkeeprr --url https://<your-server>/api/mcp
codex mcp login bookkeeprr
```

### OpenClaw

([registry](https://docs.openclaw.ai/cli/mcp/registry), [transports](https://docs.openclaw.ai/cli/mcp/transports))

Stop the OpenClaw Gateway first (config writes need it stopped).

```sh
openclaw mcp add bookkeeprr --url https://<your-server>/api/mcp --transport streamable-http --auth oauth
openclaw mcp login bookkeeprr
```

### Hermes

([CLI](https://hermes-agent.nousresearch.com/docs/reference/cli-commands), [MCP config](https://hermes-agent.nousresearch.com/docs/user-guide/features/mcp))

```sh
hermes mcp add bookkeeprr --url https://<your-server>/api/mcp --auth oauth
```

If the browser did not open, run:

```sh
hermes mcp login bookkeeprr
```

In a running session, run `/reload-mcp` to pick up the change.

## Headless setup (manual token)

On a machine without a browser (a server, a container, CI), create an agent token by hand and give it to the client as a bearer token. A manual token is a `bkm_...` string that works only on `/api/mcp`, lasts until its expiry (7, 30 or 90 days) and cannot be refreshed; create a new one when it runs out.

Create one in the web app under **Account, AI agents, Create a token**: give it a name, pick how long it lasts and Read-only or Full access. The token is shown once, right after you create it; copy it then, because it can't be shown again.

Alternatively, create one with the API, authenticating as yourself with a personal API key (**Account → API keys**):

```sh
curl -X POST https://<your-server>/api/auth/me/agents/manual-token \
  -H 'Authorization: Bearer bkr_...' \
  -H 'Content-Type: application/json' \
  -d '{"name": "Build server", "days": 30, "access": "read"}'
```

`access` is `full` or `read`. The response contains the token once (`{ "id", "token", "expiresAt" }`); store it somewhere safe. Manual tokens show up in the connected agents list and are revoked the same way.

Then configure the client, with `<token>` replaced by the token:

**Claude Code**

```sh
claude mcp add --transport http bookkeeprr https://<your-server>/api/mcp --header "Authorization: Bearer <token>"
```

**Codex** - export the token, then add this to `~/.codex/config.toml` (no login needed):

```sh
export BOOKKEEPRR_MCP_TOKEN=<token>
```

```toml
[mcp_servers.bookkeeprr]
url = "https://<your-server>/api/mcp"
bearer_token_env_var = "BOOKKEEPRR_MCP_TOKEN"
```

**OpenClaw**

```sh
openclaw mcp set bookkeeprr '{"url":"https://<your-server>/api/mcp","transport":"streamable-http","headers":{"Authorization":"Bearer <token>"}}'
```

Leave out `--auth oauth` here: OpenClaw ignores static `Authorization` headers while OAuth is enabled.

**Hermes** - add this to `~/.hermes/config.yaml`, then run `/reload-mcp`:

```yaml
mcp_servers:
  bookkeeprr:
    url: 'https://<your-server>/api/mcp'
    headers:
      Authorization: 'Bearer <token>'
```

claude.ai has no headless mode; use the browser sign-in.

## Behind a reverse proxy

The OAuth documents and the sign-in redirect must point at the address the agent uses, not the address bookkeeprr sees inside your network. bookkeeprr works out its public address from, in order:

1. the **Public URL** setting, if an admin set it under **Settings, Authentication, Server address** (leave it empty to use the detected address, which the card shows). The API equivalent is `PUT /api/settings/public-url` with `{ "url": "https://books.example.com" }`; `GET` shows the address in use,
2. the `X-Forwarded-Proto` and `X-Forwarded-Host` headers,
3. the `Host` header (as `http`).

Make sure your reverse proxy:

- forwards `X-Forwarded-Proto` and `X-Forwarded-Host` (or set the Public URL setting instead),
- passes `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server` (and paths below them) through to bookkeeprr; clients look for these at the root of your domain,
- passes the `Authorization` and `WWW-Authenticate` headers through unchanged,
- does not put forward-auth or another login wall in front of `/api/mcp`, `/api/oauth/*` or `/.well-known/oauth-*`. These endpoints authenticate on their own; the approval page itself still uses your normal sign-in.

## Troubleshooting

**The client keeps asking to sign in, or loops on 401.** Check `https://<your-server>/.well-known/oauth-protected-resource` in a browser: it must return JSON whose `resource` is exactly the MCP URL you configured and whose `authorization_servers` is your public address. If either shows an internal address (for example `http://bookkeeprr:3000`), fix the forwarded headers or set the Public URL. Also confirm that nothing in front of bookkeeprr strips the `Authorization` header. If the connection expired or was revoked, remove the server from the client and add it again.

**The approval page says "This sign-in link is not valid" with the reason `invalid_redirect_uri`, or the browser lands on the wrong host after approving.** The client registered a callback address that does not match the one it is now using (common after changing ports or moving the client to another machine). Remove the server from the client and add it again so it registers afresh. Callback addresses must be `https`, a custom app scheme, or plain `http` on `localhost`, `127.0.0.1` or `[::1]`.

**Approving shows "Approval was blocked because this page's address doesn't match the server's public address".** bookkeeprr only accepts the approval from a page served at its public address, and the address in your browser differs from the one it worked out (see [Behind a reverse proxy](#behind-a-reverse-proxy)). Ask an admin to set **Settings, Authentication, Server address** to the address in your browser, or make sure your reverse proxy forwards `X-Forwarded-Proto` and `X-Forwarded-Host`.

**"invalid_target" or a resource mismatch.** The MCP URL the client was given differs from the address bookkeeprr reports (for example `http` vs `https`, or a different hostname). Use exactly the URL from the troubleshooting check above.

**The agent cannot see a tool or gets "permission denied".** The agent has exactly your permissions. Read-only approvals hide every tool that changes something, and admin-only tools need an admin account. Approve the agent again with Full access if it needs to make changes.

**A personal API key or the system API key does not work on `/api/mcp`.** That is intended: only agent tokens from the approval flow or a manual token are accepted there, and agent tokens are not accepted anywhere else in the API.
