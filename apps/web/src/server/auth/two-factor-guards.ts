import { NextResponse } from 'next/server';

/**
 * The 409 two-factor setup and enable answer while 2FA is already on: a new
 * secret must never silently replace the one the user's authenticator holds
 * (nor fresh recovery codes the saved ones). Turning it off first, which asks
 * for the password, is the way to re-enroll.
 */
export function totpAlreadyEnabled(): NextResponse {
  return NextResponse.json(
    {
      message:
        'Two-factor authentication is already on. Turn it off first to set up a new authenticator.',
    },
    { status: 409 },
  );
}
