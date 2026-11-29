import { redirect } from 'next/navigation';

/** Delete account moved to Profile and Sign out everywhere to Devices. */
export default function AccountDangerPage(): never {
  redirect('/account/profile#delete-account');
}
