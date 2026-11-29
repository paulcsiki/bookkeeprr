import { CoverWall } from '@bookkeeprr/ui';
import { ChangePasswordForm } from './ChangePasswordForm';

export const dynamic = 'force-dynamic';

/**
 * Fallback for sessions that reach the app with a temporary password some
 * other way than the sign-in form (which asks inline). Same stage and card as
 * /login.
 */
export default function ChangePasswordPage(): React.JSX.Element {
  return (
    <main className="login-stage">
      <CoverWall cols={12} perCol={10} responsive />
      <div className="login-scrim" />
      <div className="login-vignette" />
      <div className="login-content">
        <ChangePasswordForm />
      </div>
    </main>
  );
}
