'use client';

import { useState } from 'react';
import { AlertTriangle, Check, Download, Loader2 } from 'lucide-react';
import { apiFetch } from '@/lib/api-fetch';
import { Field, ObInput, ObBtn, StatusLine, StatusPill, Toggle } from '../primitives';

export type QbtInitial = {
  host: string;
  port: number;
  username: string;
  password: string;
  useHttps: boolean;
};
type Props = {
  initial: QbtInitial;
  onSavedChange: (saved: boolean) => void;
  /** The values the server last accepted, so a remount starts from them. */
  onSaved?: (settings: QbtInitial) => void;
};
type TestState = 'idle' | 'testing' | 'ok' | 'err';

export function QbtStep({ initial, onSavedChange, onSaved }: Props): React.JSX.Element {
  const [host, setHost] = useState(initial.host);
  const [port, setPort] = useState(String(initial.port));
  const [username, setUsername] = useState(initial.username);
  const [password, setPassword] = useState('');
  const [useHttps, setUseHttps] = useState(initial.useHttps);
  const [saved, setSaved] = useState(initial.host.length > 0 && initial.username.length > 0);
  const [saving, setSaving] = useState(false);
  const [test, setTest] = useState<TestState>('idle');
  const [testMsg, setTestMsg] = useState('');

  function dirty(): void {
    // Only the draft is dirty: the server still holds the last save, so the
    // parent's persisted flag (and Next) is left alone.
    setSaved(false);
    setTest('idle');
  }

  // Same rule the wizard uses for "qBittorrent is set up": a host and a
  // username. Without them a save would unlock Continue for an unusable client.
  const complete = host.trim().length > 0 && username.trim().length > 0;

  async function save(): Promise<void> {
    if (!complete) return;
    setSaving(true);
    try {
      const r = await apiFetch('/api/settings/qbt', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          host,
          port: parseInt(port || '0', 10),
          username,
          password,
          useHttps,
        }),
      });
      if (!r.ok) {
        const b = (await r.json().catch(() => ({}))) as { error?: string };
        setTest('err');
        setTestMsg(b.error ?? `HTTP ${r.status}`);
        return;
      }
      setSaved(true);
      onSavedChange(true);
      onSaved?.({
        host,
        port: parseInt(port || '0', 10),
        username,
        // Never echo the secret back; a placeholder marks that one is stored.
        password: password ? '****' : initial.password,
        useHttps,
      });
    } finally {
      setSaving(false);
    }
  }

  async function runTest(): Promise<void> {
    if (!password) {
      setTest('err');
      setTestMsg('Enter a password to test.');
      return;
    }
    setTest('testing');
    setTestMsg('');
    try {
      const r = await apiFetch('/api/qbt/test-connection', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          host,
          port: parseInt(port || '0', 10),
          username,
          password,
          useHttps,
        }),
      });
      const b = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        setTest('err');
        setTestMsg(b.error ?? `HTTP ${r.status}`);
        return;
      }
      setTest('ok');
      setTestMsg(`Reached ${host}:${port}`);
    } catch (e) {
      setTest('err');
      setTestMsg(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <section
      className={
        'rounded-2xl border bg-[var(--color-elevated)] p-5 ' +
        (saved ? 'border-[var(--color-ok)]' : 'border-border')
      }
      aria-labelledby="qbt-card-title"
    >
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-card text-primary">
          <Download className="size-5" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15.5px] font-semibold" id="qbt-card-title">
            qBittorrent
          </h2>
          <p className="text-[13px] text-muted-foreground">
            Downloads volumes, issues, books and audiobooks from your indexers. Testing is optional:
            a client that is offline right now won&apos;t block setup.
          </p>
        </div>
        {saved && <StatusPill tone="ok">Saved</StatusPill>}
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_110px]">
        <Field label="Host" htmlFor="host">
          <ObInput
            id="host"
            value={host}
            onChange={(v) => {
              setHost(v);
              dirty();
            }}
            placeholder="qbittorrent"
            mono
          />
        </Field>
        <Field label="Port" htmlFor="port">
          <ObInput
            id="port"
            value={port}
            onChange={(v) => {
              setPort(v.replace(/\D/g, '').slice(0, 5));
              dirty();
            }}
            inputMode="numeric"
            mono
          />
        </Field>
        <Field label="Username" htmlFor="username">
          <ObInput
            id="username"
            value={username}
            onChange={(v) => {
              setUsername(v);
              dirty();
            }}
            placeholder="admin"
            mono
          />
        </Field>
        <div className="hidden sm:block" />
        <div className="sm:col-span-2">
          <Field label="Password" htmlFor="password">
            <ObInput
              id="password"
              value={password}
              onChange={(v) => {
                setPassword(v);
                dirty();
              }}
              type="password"
              placeholder={initial.password ? 'Unchanged (leave blank to keep)' : ''}
              autoComplete="new-password"
            />
          </Field>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3 text-[14px]">
        <Toggle
          label="Use HTTPS"
          on={useHttps}
          onChange={(v) => {
            setUseHttps(v);
            dirty();
          }}
        />
        <span>Use HTTPS</span>
        <span className="min-w-0 truncate font-mono text-[12.5px] text-muted-foreground">
          {useHttps ? 'https' : 'http'}://{host || 'host'}:{port}
        </span>
      </div>

      <div className="mt-4 flex flex-col gap-3">
        {test === 'testing' && (
          <StatusLine tone="muted">
            <Loader2 className="mt-0.5 size-3.5 animate-spin" aria-hidden /> Testing connection...
          </StatusLine>
        )}
        {test === 'ok' && (
          <StatusLine tone="ok">
            <Check className="mt-0.5 size-3.5" strokeWidth={2.4} aria-hidden /> Connection OK -{' '}
            {testMsg}
          </StatusLine>
        )}
        {test === 'err' && (
          <StatusLine tone="err">
            <AlertTriangle className="mt-0.5 size-3.5" aria-hidden /> {testMsg}
          </StatusLine>
        )}
        <div className="flex flex-wrap gap-2">
          <ObBtn variant="outline" loading={test === 'testing'} onClick={() => void runTest()}>
            Test
          </ObBtn>
          <ObBtn
            variant="outline"
            loading={saving}
            disabled={!complete}
            onClick={() => void save()}
          >
            {saved ? 'Saved' : 'Save'}
          </ObBtn>
        </div>
      </div>
    </section>
  );
}
