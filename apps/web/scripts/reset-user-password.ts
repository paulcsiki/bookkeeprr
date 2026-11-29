#!/usr/bin/env node
// Usage (inside the container, working directory /app/apps/web):
//   node dist/reset-user-password.cjs <username> <newPassword>
//   node dist/reset-user-password.cjs --list-admins
//   node dist/reset-user-password.cjs --reset-2fa <username>
//
// --reset-2fa turns two-factor off for the account (for an admin who lost the
// authenticator and the recovery codes); the password is left as it is.
//
// Resets the user's password and forces them to change it on next login.
// Signs the user out everywhere (web sessions, mobile tokens, pending sign-in
// codes, AI agent grants, calendar feed link), like an admin reset in the app.
//
// Exits:
//   0 on success
//   1 on missing arguments
//   2 on user not found
//   3 on password policy violation
//   4 on DB error

import {
  cliListAdmins,
  cliResetTwoFactor,
  cliResetUserPassword,
} from '../src/server/auth/cli-reset-password';

async function main(): Promise<void> {
  const [, , first, newPassword] = process.argv;
  if (first === '--list-admins') {
    try {
      const admins = await cliListAdmins();
      if (admins.length === 0) console.log('No enabled admin accounts.');
      for (const a of admins) console.log(`${a.username}\t(${a.authSource})`);
      return;
    } catch (err) {
      console.error(`Failed: ${(err as Error).message}`);
      process.exit(4);
    }
  }
  if (first === '--reset-2fa') {
    if (!newPassword) {
      console.error('Usage: reset-user-password --reset-2fa <username>');
      process.exit(1);
    }
    try {
      const r = await cliResetTwoFactor(newPassword);
      if (r.kind === 'not_found') {
        console.error(`User not found: ${newPassword}`);
        process.exit(2);
      }
      if (r.kind === 'not_enabled') {
        console.log(`Two-factor is not turned on for ${r.username}; nothing to do`);
        return;
      }
      console.log(`Turned off two-factor for user ${r.username} (id=${r.userId})`);
      console.log('They can sign in with their password and enroll again from Account');
      return;
    } catch (err) {
      console.error(`Failed: ${(err as Error).message}`);
      process.exit(4);
    }
  }
  const username = first;
  if (!username || !newPassword) {
    console.error('Usage: reset-user-password <username> <newPassword>');
    console.error('       reset-user-password --list-admins');
    console.error('       reset-user-password --reset-2fa <username>');
    process.exit(1);
  }
  try {
    const result = await cliResetUserPassword(username, newPassword);
    if (result.kind === 'policy') {
      console.error(`Password policy: ${result.reason}`);
      process.exit(3);
    }
    if (result.kind === 'not_found') {
      console.error(`User not found: ${username}`);
      process.exit(2);
    }
    console.log(`Reset password for user ${result.username} (id=${result.userId})`);
    console.log('Signed the user out of every session, device and agent');
    console.log('User will be prompted to change password on next login');
  } catch (err) {
    console.error(`Failed: ${(err as Error).message}`);
    process.exit(4);
  }
}

void main();
