import { redirect } from 'next/navigation';

// Moved: this setting now lives on /settings/download-clients.
export default function MovedSettingsPage(): never {
  redirect('/settings/download-clients#torrent-client');
}
