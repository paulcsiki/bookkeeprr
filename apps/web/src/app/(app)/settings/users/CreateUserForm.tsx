'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Eye, EyeOff, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api-fetch';
import { errorMessage } from '@/lib/api-error';
import { EMAIL_MAX_LENGTH, emailProblem, isValidEmail } from '@/lib/email';
import { Button } from '@/components/ui/button';
import {
  Cards,
  PageHead,
  Row,
  SegEnd,
  SettingsCard,
  ToggleEnd,
  inputCls,
} from '@/components/settings/ui';

export function CreateUserForm(): React.JSX.Element {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<'admin' | 'user'>('user');
  const [forceChange, setForceChange] = useState(true);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    if (!isValidEmail(email)) {
      toast.error(emailProblem(email));
      return;
    }
    setPending(true);
    try {
      const r = await apiFetch('/api/users', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // Accounts are identified by email: the API's `username` holds it.
        body: JSON.stringify({
          username: email.trim(),
          password,
          role,
          mustChangePassword: forceChange,
          // Optional: left out when blank.
          ...(displayName.trim() ? { displayName: displayName.trim() } : {}),
        }),
      });
      if (!r.ok) {
        toast.error(await errorMessage(r, 'Could not add the user'));
        return;
      }
      toast.success('User created');
      // /settings/users is force-dynamic: navigating there re-runs the server
      // page (listUsers → fresh UsersList seed), so the new user shows on
      // return without an explicit router.refresh().
      router.push('/settings/users');
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <PageHead
        title="Add user"
        desc="For people who sign in with an email and password. Single sign-on and reverse-proxy sign-in users are created on first sign-in."
        actions={
          <Button variant="ghost" onClick={() => router.push('/settings/users')}>
            <ArrowLeft aria-hidden /> Back to users
          </Button>
        }
      />
      <form onSubmit={onSubmit}>
        <Cards>
          <SettingsCard title="Account" icon={UserPlus}>
            <Row label="Email" htmlFor="create-email" help="They sign in with this address.">
              <input
                id="create-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                maxLength={EMAIL_MAX_LENGTH}
                autoComplete="off"
                className={inputCls}
              />
            </Row>
            <Row
              label="Display name"
              htmlFor="create-display-name"
              help="Optional. Shown instead of their email; they can change it later."
            >
              <input
                id="create-display-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                maxLength={80}
                autoComplete="off"
                className={inputCls}
              />
            </Row>
            <Row
              label="Initial password"
              htmlFor="create-password"
              help="At least 8 characters. Share it with them yourself; they can change it on first sign-in."
            >
              <div className="flex h-10 items-center rounded-lg border border-input bg-sunken pl-3 pr-1 focus-within:border-primary">
                <input
                  id="create-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  className="min-w-0 flex-1 bg-transparent font-mono text-[13.5px] text-foreground outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground"
                >
                  {showPassword ? (
                    <EyeOff className="size-4" aria-hidden />
                  ) : (
                    <Eye className="size-4" aria-hidden />
                  )}
                </button>
              </div>
            </Row>
            <Row label="Role">
              <SegEnd
                label="Role"
                value={role}
                onChange={setRole}
                options={[
                  { v: 'user', l: 'User' },
                  { v: 'admin', l: 'Admin' },
                ]}
              />
            </Row>
            <Row label="Ask for a new password at first sign-in" htmlFor="create-force-change">
              <ToggleEnd
                id="create-force-change"
                label="Force password change on first login"
                on={forceChange}
                onChange={setForceChange}
              />
            </Row>
          </SettingsCard>
          <div className="flex justify-end">
            <Button type="submit" disabled={pending} className="rounded-lg px-4 font-semibold">
              {pending ? 'Adding...' : 'Add user'}
            </Button>
          </div>
        </Cards>
      </form>
    </>
  );
}
