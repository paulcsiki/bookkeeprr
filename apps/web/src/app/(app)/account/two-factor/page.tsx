import { redirect } from 'next/navigation';

/** Two-factor now lives on Sign-in & security; keep old links working. */
export default function AccountTwoFactorPage(): never {
  redirect('/account/security');
}
