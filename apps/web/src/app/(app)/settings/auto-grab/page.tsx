import { redirect } from 'next/navigation';

// Moved: this setting now lives on /settings/matching.
export default function MovedSettingsPage(): never {
  redirect('/settings/matching');
}
