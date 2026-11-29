'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Smartphone } from 'lucide-react';
import { apiFetch } from '@/lib/api-fetch';
import { CLOUD_FEATURES_ENABLED } from '@/lib/features';
import { Card, PageHead, Row, Toggle } from './ui';

type PushPrefs = {
  pushGrabSuccess: boolean;
  pushImportSuccess: boolean;
  pushFailure: boolean;
  pushUpdateAvailable: boolean;
};

const ROWS: Array<{ k: keyof PushPrefs; label: string; help: string }> = [
  {
    k: 'pushGrabSuccess',
    label: 'Release grabbed',
    help: 'A download was sent to the torrent client.',
  },
  { k: 'pushImportSuccess', label: 'Import finished', help: 'New files landed in the library.' },
  { k: 'pushFailure', label: 'Something failed', help: 'A grab or an import did not work.' },
  { k: 'pushUpdateAvailable', label: 'Update available', help: 'A new server version is out.' },
];

/**
 * Account > Notifications: which events push to the mobile app on your paired
 * phones. Your own choice, separate from the server's Discord / Apprise
 * messages that admins set up in Settings > Notifications.
 */
export function NotificationsSection(): React.JSX.Element {
  const qc = useQueryClient();
  const prefs = useQuery({
    queryKey: ['me-notifications'],
    queryFn: async (): Promise<PushPrefs> => {
      const r = await apiFetch('/api/auth/me/notifications');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const body = (await r.json()) as { prefs: PushPrefs };
      return body.prefs;
    },
  });

  const save = useMutation({
    mutationFn: async (patch: Partial<PushPrefs>): Promise<PushPrefs> => {
      const r = await apiFetch('/api/auth/me/notifications', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (!r.ok) throw new Error('Could not save the setting');
      const body = (await r.json()) as { prefs: PushPrefs };
      return body.prefs;
    },
    onSuccess: (next) => qc.setQueryData(['me-notifications'], next),
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <>
      <PageHead
        title="Notifications"
        desc="What the mobile app tells you about on your paired phones. Discord and Apprise messages are set up by an admin in Settings."
      />
      <Card
        title="Push to my phones"
        icon={Smartphone}
        desc={
          CLOUD_FEATURES_ENABLED
            ? 'Sent to every phone signed in to the mobile app with notifications allowed.'
            : "Push needs the server's cloud connection, which is not available yet. Your choices are saved and apply once it is."
        }
      >
        {prefs.isLoading ? (
          <p className="px-5 py-4 text-sm text-muted-foreground">Loading...</p>
        ) : prefs.isError || prefs.data === undefined ? (
          <p className="px-5 py-4 text-sm text-[var(--color-err)]">
            Could not load your notification settings.
          </p>
        ) : (
          ROWS.map((row) => (
            <Row key={row.k} label={row.label} help={row.help}>
              <div className="flex md:justify-end">
                <Toggle
                  label={row.label}
                  on={prefs.data[row.k]}
                  disabled={save.isPending}
                  onChange={(v) => save.mutate({ [row.k]: v })}
                />
              </div>
            </Row>
          ))
        )}
      </Card>
    </>
  );
}
