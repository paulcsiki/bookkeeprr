import { redirect } from 'next/navigation';

// Moved: this setting now lives on /settings/metadata.
export default function MovedSettingsPage(): never {
  redirect('/settings/metadata#search-providers');
}
