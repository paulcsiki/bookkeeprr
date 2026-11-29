import { z } from 'zod';
import { multiTool, op, simpleTool, toolList } from '@/server/mcp/define-tool';
import { route } from '@/server/mcp/route-ref';
import {
  UserCreateBody,
  UserPatchBody,
  UserResetPasswordBody,
} from '@/server/openapi/schemas/users';
import { GET as usersGet, POST as usersPost } from '@/app/api/users/route';
import { PATCH as userPatch, DELETE as userDelete } from '@/app/api/users/[id]/route';
import { POST as resetPasswordPost } from '@/app/api/users/[id]/reset-password/route';
import { GET as oidcConfigGet } from '@/app/api/auth/oidc/config/route';
import { GET as oidcInfoGet } from '@/app/api/auth/oidc/info/route';
import { GET as forwardAuthGet } from '@/app/api/auth/forward-auth/config/route';
import { POST as forwardAuthValidatePost } from '@/app/api/auth/forward-auth/validate/route';

const userId = z.number().int().describe('User id from list_users.');

const listUsers = simpleTool({
  name: 'list_users',
  title: 'List users',
  description:
    'List all bookkeeprr user accounts with role, disabled state, auth source (local, OIDC, forward-auth) and last login. Never includes password hashes.',
  input: z.object({}),
  ref: route('GET', '/api/users', usersGet, { safe: true }),
  adminOnly: true,
});

const manageUser = multiTool({
  name: 'manage_user',
  title: 'Create or update a user',
  description:
    'Admin user management. action "create": add a local account (username, password meeting the policy, role; mustChangePassword defaults to true); the password you pass is not echoed back and the new user must change it at first sign-in (mustChangePassword is always forced on for agents). Agents can only create members: role "admin" is refused (403). "update": change a user\'s role (admin or user) or disable/enable them (disabling signs them out everywhere). The last admin cannot be demoted or disabled. Agents cannot promote anyone to admin, nor demote, disable or re-enable an admin (403). Deleting and password resets are separate tools.',
  selector: 'action',
  ops: {
    create: op({
      schema: UserCreateBody,
      ref: route('POST', '/api/users', usersPost),
      toInput: (a) => ({ body: a }),
    }),
    update: op({
      schema: z.object({ id: userId, ...UserPatchBody.shape }),
      ref: route('PATCH', '/api/users/{id}', userPatch),
      toInput: ({ id, ...body }) => ({ params: { id: String(id) }, body }),
    }),
  },
  adminOnly: true,
});

const deleteUser = simpleTool({
  name: 'delete_user',
  title: 'Delete a user',
  description:
    'Permanently delete a user account and its per-user data. You cannot delete yourself or the last admin, and agents cannot delete any admin (403).',
  input: z.object({ id: userId }),
  ref: route('DELETE', '/api/users/{id}', userDelete),
  toInput: (a) => ({ params: { id: String(a.id) } }),
  adminOnly: true,
  destructive: true,
});

const resetUserPassword = simpleTool({
  name: 'reset_user_password',
  title: 'Reset a user password',
  description:
    "Set a new password for a user (you supply it; it must meet the password policy) and sign them out of every session. The new password must be changed at first sign-in (forced on for agents). Resetting an admin's password (your own included) is not possible via an agent (403). Single sign-on and reverse-proxy accounts have no password to reset (409).",
  input: z.object({ id: userId, ...UserResetPasswordBody.shape }),
  ref: route('POST', '/api/users/{id}/reset-password', resetPasswordPost),
  toInput: ({ id, ...body }) => ({ params: { id: String(id) }, body }),
  adminOnly: true,
  destructive: true,
});

const getAuthConfig = multiTool({
  name: 'get_auth_config',
  title: 'Get sign-in configuration',
  description:
    'Read authentication settings (admin only, including the oidc_login_info area). area "oidc": OIDC single sign-on config (client secret masked); "forward_auth": reverse-proxy header authentication config (trusted proxies, header names); "oidc_login_info": what the login page shows (enabled, button label).',
  selector: 'area',
  ops: {
    oidc: op({
      schema: z.object({}),
      ref: route('GET', '/api/auth/oidc/config', oidcConfigGet, { safe: true }),
    }),
    forward_auth: op({
      schema: z.object({}),
      ref: route('GET', '/api/auth/forward-auth/config', forwardAuthGet, { safe: true }),
    }),
    oidc_login_info: op({
      schema: z.object({}),
      ref: route('GET', '/api/auth/oidc/info', oidcInfoGet, { safe: true }),
    }),
  },
  adminOnly: true,
});

const testAuthConfig = multiTool({
  name: 'test_auth_config',
  title: 'Test sign-in configuration',
  description:
    'Check sign-in settings without saving them (OIDC is tested in the web UI). area "forward_auth": validate trustedProxies CIDRs and userHeader (the readiness result reflects this agent request, so it normally reports not ready).',
  selector: 'area',
  ops: {
    forward_auth: op({
      schema: z.object({
        trustedProxies: z.array(z.string()),
        userHeader: z.string().min(1),
      }),
      ref: route('POST', '/api/auth/forward-auth/validate', forwardAuthValidatePost, {
        safe: true,
      }),
      toInput: (a) => ({ body: a }),
    }),
  },
  adminOnly: true,
});

export const ADMIN_TOOLS = toolList(
  listUsers,
  manageUser,
  deleteUser,
  resetUserPassword,
  getAuthConfig,
  testAuthConfig,
);
