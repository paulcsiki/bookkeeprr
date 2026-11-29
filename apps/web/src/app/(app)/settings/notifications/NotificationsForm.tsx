'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Bell, ListChecks, Send, Zap } from 'lucide-react';
import {
  CardBody,
  Cards,
  Conn,
  Row,
  SaveBar,
  Secret,
  SettingsCard,
  TestButton,
  TextIn,
  ToggleEnd,
  useConnCheck,
  useDraft,
} from '@/components/settings/ui';
import { apiFetch } from '@/lib/api-fetch';
import { RelativeTime } from '@/components/RelativeTime';

type SettingsResponse = {
  discordWebhookUrl: string | null;
  discordWebhookConfigured: boolean;
  discordUsername: string;
  discordAvatarUrl: string | null;
  appriseUrl: string | null;
  appriseConfigured: boolean;
  eventGrabSuccess: boolean;
  eventImportSuccess: boolean;
  eventFailure: boolean;
  /** Last delivery outcome per target (absent on older servers). */
  deliveryStatus?: { discord: TargetStatus; apprise: TargetStatus };
};

type TargetStatus = {
  lastSuccessAt: string | null;
  lastErrorAt: string | null;
  lastError: string | null;
};

type TransportResult = 'ok' | 'not-configured' | { error: string };
type TestResult = { discord: TransportResult; apprise: TransportResult };

type Draft = {
  /** Typed webhook URL; '' keeps the stored one. */
  discordWebhookUrl: string;
  removeDiscord: boolean;
  discordUsername: string;
  discordAvatarUrl: string;
  /** Typed Apprise URL; '' keeps the stored one. */
  appriseUrl: string;
  removeApprise: boolean;
  eventGrabSuccess: boolean;
  eventImportSuccess: boolean;
  eventFailure: boolean;
};

export function NotificationsForm(): React.JSX.Element {
  const settings = useQuery({
    queryKey: ['notifications-settings'],
    queryFn: async (): Promise<SettingsResponse> => {
      const r = await apiFetch('/api/settings/notifications');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    },
  });

  if (!settings.data) {
    return <p className="text-sm text-muted-foreground">Loading...</p>;
  }
  return <NotificationsCards data={settings.data} />;
}

function draftFrom(d: SettingsResponse): Draft {
  return {
    discordWebhookUrl: '',
    removeDiscord: false,
    discordUsername: d.discordUsername,
    discordAvatarUrl: d.discordAvatarUrl ?? '',
    appriseUrl: '',
    removeApprise: false,
    eventGrabSuccess: d.eventGrabSuccess,
    eventImportSuccess: d.eventImportSuccess,
    eventFailure: d.eventFailure,
  };
}

function NotificationsCards({ data }: { data: SettingsResponse }): React.JSX.Element {
  const qc = useQueryClient();
  const d = useDraft<Draft>(draftFrom(data));
  const [stored, setStored] = useState({
    discord: data.discordWebhookConfigured,
    apprise: data.appriseConfigured,
  });
  // A refetch (after a save, or a change elsewhere) is the source of truth.
  const { commit } = d;
  useEffect(() => {
    setStored({ discord: data.discordWebhookConfigured, apprise: data.appriseConfigured });
    commit(draftFrom(data));
    // Re-sync only on new server data.
  }, [data]);

  // The test endpoint sends a real message, so channels are never checked automatically.
  const discordConn = useConnCheck(stored.discord, undefined, { auto: false });
  const appriseConn = useConnCheck(stored.apprise, undefined, { auto: false });

  const save = useMutation({
    mutationFn: async (v: Draft) => {
      const r = await apiFetch('/api/settings/notifications', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          // '' keeps the stored URL; null clears it.
          discordWebhookUrl: v.removeDiscord ? null : v.discordWebhookUrl,
          discordUsername: v.discordUsername,
          discordAvatarUrl: v.discordAvatarUrl || null,
          appriseUrl: v.removeApprise ? null : v.appriseUrl,
          eventGrabSuccess: v.eventGrabSuccess,
          eventImportSuccess: v.eventImportSuccess,
          eventFailure: v.eventFailure,
        }),
      });
      if (!r.ok) {
        const body = (await r.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? `HTTP ${r.status}`);
      }
    },
    onSuccess: (_r, v) => {
      toast.success('Saved');
      // Clear the secret drafts so the form goes clean: a secret-only change
      // returns an identical masked GET, so the refetch alone would not.
      setStored({
        discord: v.removeDiscord ? false : stored.discord || v.discordWebhookUrl.length > 0,
        apprise: v.removeApprise ? false : stored.apprise || v.appriseUrl.length > 0,
      });
      d.commit({
        ...v,
        discordWebhookUrl: '',
        removeDiscord: false,
        appriseUrl: '',
        removeApprise: false,
      });
      void qc.invalidateQueries({ queryKey: ['notifications-settings'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  async function sendTest(): Promise<string> {
    const r = await apiFetch('/api/settings/notifications/test', { method: 'POST' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const result = (await r.json()) as TestResult;
    const lines: string[] = [];
    let failed = false;
    const channels = [
      ['Discord', result.discord, discordConn],
      ['Apprise', result.apprise, appriseConn],
    ] as const;
    for (const [name, status, conn] of channels) {
      if (status === 'ok') {
        lines.push(`${name}: sent`);
        conn.onState('ok', 'Test message sent');
      } else if (status === 'not-configured') {
        lines.push(`${name}: not configured`);
      } else {
        failed = true;
        lines.push(`${name}: ${status.error}`);
        conn.onState('fail', status.error);
      }
    }
    if (result.discord === 'not-configured' && result.apprise === 'not-configured') {
      throw new Error('No channel is configured yet');
    }
    if (failed) throw new Error(lines.join(', '));
    return lines.join(', ');
  }

  const v = d.v;
  return (
    <>
      <Cards>
        <SettingsCard
          title="Discord"
          desc="Post grab and import notifications to a Discord channel via webhook."
          icon={Send}
          right={
            <Conn state={discordConn.state} word={discordConn.word} detail={discordConn.detail} />
          }
        >
          <Row
            label="Webhook URL"
            help="Channel settings, Integrations, Webhooks."
            htmlFor="discord-url"
          >
            <Secret
              id="discord-url"
              label="Webhook URL"
              placeholder="https://discord.com/api/webhooks/..."
              stored={stored.discord}
              value={v.discordWebhookUrl}
              onChange={(discordWebhookUrl) => d.patch({ discordWebhookUrl })}
              removed={v.removeDiscord}
              onRemove={(removeDiscord) => d.patch({ removeDiscord, discordWebhookUrl: '' })}
            />
          </Row>
          <Row label="Username" htmlFor="discord-username">
            <TextIn
              id="discord-username"
              value={v.discordUsername}
              onChange={(discordUsername) => d.patch({ discordUsername })}
            />
          </Row>
          <Row label="Avatar URL" help="Optional." htmlFor="discord-avatar">
            <TextIn
              id="discord-avatar"
              mono
              value={v.discordAvatarUrl}
              placeholder="https://"
              onChange={(discordAvatarUrl) => d.patch({ discordAvatarUrl })}
            />
          </Row>
          {stored.discord && <DeliveryLine status={data.deliveryStatus?.discord} />}
        </SettingsCard>

        <SettingsCard
          title="Apprise"
          desc="Fan notifications out to Telegram, Pushover, email and dozens more through an Apprise API endpoint."
          icon={Bell}
          right={
            <Conn state={appriseConn.state} word={appriseConn.word} detail={appriseConn.detail} />
          }
        >
          <Row label="Apprise URL" htmlFor="apprise-url">
            <Secret
              id="apprise-url"
              label="Apprise URL"
              placeholder="http://apprise:8000/notify/<token>"
              stored={stored.apprise}
              value={v.appriseUrl}
              onChange={(appriseUrl) => d.patch({ appriseUrl })}
              removed={v.removeApprise}
              onRemove={(removeApprise) => d.patch({ removeApprise, appriseUrl: '' })}
            />
          </Row>
          {stored.apprise && <DeliveryLine status={data.deliveryStatus?.apprise} />}
        </SettingsCard>

        <SettingsCard
          title="Events"
          desc="Which events send a notification on the channels above."
          icon={ListChecks}
        >
          <Row label="Grab success" help="A release was sent to the download client.">
            <ToggleEnd
              id="ev-grab"
              label="Grab success"
              on={v.eventGrabSuccess}
              onChange={(eventGrabSuccess) => d.patch({ eventGrabSuccess })}
            />
          </Row>
          <Row label="Import success" help="A download was imported into the library.">
            <ToggleEnd
              id="ev-import"
              label="Import success"
              on={v.eventImportSuccess}
              onChange={(eventImportSuccess) => d.patch({ eventImportSuccess })}
            />
          </Row>
          <Row label="Grab or import failure">
            <ToggleEnd
              id="ev-failure"
              label="Grab or import failure"
              on={v.eventFailure}
              onChange={(eventFailure) => d.patch({ eventFailure })}
            />
          </Row>
        </SettingsCard>

        <SettingsCard
          title="Send a test"
          desc="Sends a test message to every configured channel using the saved settings."
          icon={Zap}
        >
          <CardBody>
            <TestButton
              label="Send test message"
              disabled={!stored.discord && !stored.apprise}
              onTest={sendTest}
            />
          </CardBody>
        </SettingsCard>
      </Cards>
      <SaveBar
        dirty={d.dirty}
        saving={save.isPending}
        onDiscard={d.reset}
        onSave={() => save.mutate(d.v)}
      />
    </>
  );
}

/**
 * The target's latest delivery outcome. Sends are retried 3 times; a failure
 * shown here is the last error once every retry was used up.
 */
function DeliveryLine({ status }: { status: TargetStatus | undefined }): React.JSX.Element | null {
  if (status === undefined) return null;
  const failedLast =
    status.lastErrorAt !== null &&
    (status.lastSuccessAt === null || status.lastErrorAt > status.lastSuccessAt);
  if (failedLast) {
    return (
      <p className="px-5 pb-4 text-[13px] text-[var(--color-err)]" role="status">
        Last delivery failed <RelativeTime date={status.lastErrorAt!} />:{' '}
        <span className="font-mono">{status.lastError}</span>
      </p>
    );
  }
  if (status.lastSuccessAt !== null) {
    return (
      <p className="px-5 pb-4 text-[13px] text-muted-foreground">
        Last delivered <RelativeTime date={status.lastSuccessAt} />
      </p>
    );
  }
  return null;
}
