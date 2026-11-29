import { redirect } from 'next/navigation';

/** Sessions are now listed under Devices; keep old links working. */
export default function AccountSessionsPage(): never {
  redirect('/account/devices');
}
