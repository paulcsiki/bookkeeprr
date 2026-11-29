'use client';

import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Check, Loader2 } from 'lucide-react';
import {
  SUWAYOMI_KEYS,
  getSuwayomiSources,
  saveSuwayomiSettings,
  testSuwayomiConnection,
  type SuwayomiAuthMode,
  type SuwayomiPreferredSource,
  type SuwayomiSettings,
} from '@/components/suwayomi/api';
import { PreferredSourcesPicker } from '@/app/(app)/settings/suwayomi/PreferredSourcesPicker';
import { Field, ObInput, ObBtn, StatusLine } from '../primitives';

function originOf(url: string): string | null {
  try {
    return new URL(url.trim()).origin;
  } catch {
    return null;
  }
}

type Props = {
  initial: SuwayomiSettings;
  initialSaved: boolean;
  onSavedChange: (saved: boolean) => void;
  /** The settings the server last accepted, so a remount starts from them. */
  onSaved?: (settings: SuwayomiSettings) => void;
};
type TestState =
  | { kind: 'idle' }
  | { kind: 'testing' }
  | { kind: 'ok'; message: string; warn: boolean }
  | { kind: 'err'; message: string };

const MODES: { value: SuwayomiAuthMode; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'basic', label: 'Basic' },
  { value: 'ui_login', label: 'UI login' },
];

export function SuwayomiCard({
  initial,
  initialSaved,
  onSavedChange,
  onSaved,
}: Props): React.JSX.Element {
  const qc = useQueryClient();
  const [baseUrl, setBaseUrl] = useState(initial.baseUrl);
  const [authMode, setAuthMode] = useState<SuwayomiAuthMode>(initial.authMode);
  const [username, setUsername] = useState(initial.username);
  const [password, setPassword] = useState('');
  const [preferred, setPreferred] = useState<SuwayomiPreferredSource[]>(initial.preferredSources);
  const [saved, setSaved] = useState(initialSaved);
  // The preferred order the server last accepted; a failed picker save rolls back to it.
  const [savedPreferred, setSavedPreferred] = useState<SuwayomiPreferredSource[]>(
    initial.preferredSources,
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [test, setTest] = useState<TestState>({ kind: 'idle' });

  const sources = useQuery({
    queryKey: SUWAYOMI_KEYS.sources,
    enabled: saved,
    queryFn: getSuwayomiSources,
  });

  // Each test is tagged with a generation; any edit or newer test bumps it, so an
  // older response never lands beside settings it was not about.
  const testGen = useRef(0);

  function dirty(): void {
    testGen.current++;
    // Only the draft is dirty: the server still holds the last save, so the
    // parent's persisted flag (and Next) is left alone.
    setSaved(false);
    setSaveError('');
    setTest({ kind: 'idle' });
  }

  async function persist(
    nextPreferred: SuwayomiPreferredSource[],
    fromPicker = false,
  ): Promise<void> {
    setSaving(true);
    setSaveError('');
    // Inputs are disabled while saving, so these are what was submitted.
    const body: SuwayomiSettings = {
      enabled: true,
      baseUrl: baseUrl.trim(),
      authMode,
      username: authMode === 'none' ? '' : username,
      // Blank keeps the stored password for the same origin.
      password: authMode === 'none' ? '' : password,
      preferredSources: nextPreferred,
      // Keep whatever is stored; 5 / 3 only when nothing is.
      maxEnqueuePerSeriesPerCycle: initial.maxEnqueuePerSeriesPerCycle || 5,
      maxConcurrentDownloads: initial.maxConcurrentDownloads || 3,
    };
    const sameOrigin = originOf(body.baseUrl) === originOf(initial.baseUrl);
    try {
      await saveSuwayomiSettings(body);
      setPassword('');
      onSaved?.({
        ...body,
        // Never echo the secret; a placeholder marks that one is stored (a blank
        // keeps the stored one only for the same origin).
        password:
          body.password.length > 0 || (authMode !== 'none' && sameOrigin && initial.password)
            ? '****'
            : '',
      });
      setSavedPreferred(nextPreferred);
      setSaved(true);
      onSavedChange(true);
      void qc.invalidateQueries({ queryKey: SUWAYOMI_KEYS.sources });
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : String(e));
      if (fromPicker) {
        // The server still holds the previous successful save: put the screen
        // back to it and leave that save (and Next) as it was.
        setPreferred(savedPreferred);
      } else {
        setSaved(false);
      }
    } finally {
      setSaving(false);
    }
  }

  async function runTest(): Promise<void> {
    const gen = ++testGen.current;
    setTest({ kind: 'testing' });
    try {
      const r = await testSuwayomiConnection({
        baseUrl: baseUrl.trim(),
        authMode,
        username: authMode === 'none' ? '' : username,
        ...(authMode !== 'none' && password.length > 0 ? { password } : {}),
      });
      if (gen !== testGen.current) return;
      setTest({
        kind: 'ok',
        message: `Suwayomi ${r.version}, ${r.sourceCount} sources`,
        warn: r.warning === 'enable-download-as-cbz',
      });
    } catch (e) {
      if (gen !== testGen.current) return;
      setTest({ kind: 'err', message: e instanceof Error ? e.message : String(e) });
    }
  }

  // The card header (title, optional toggle) lives in the Downloads step.
  return (
    <div className="mt-4 flex flex-col gap-4">
      <fieldset disabled={saving} className="contents">
        <Field label="Server URL" htmlFor="suwayomi-url">
          <ObInput
            id="suwayomi-url"
            value={baseUrl}
            onChange={(v) => {
              setBaseUrl(v);
              dirty();
            }}
            placeholder="http://suwayomi:4567"
            mono
            disabled={saving}
          />
        </Field>

        <Field
          label="Authentication"
          hint="Simple login is not supported. Use Basic auth or UI login in Suwayomi."
        >
          <div
            className="flex flex-wrap gap-x-5 gap-y-2 text-[14px]"
            role="radiogroup"
            aria-label="Authentication"
          >
            {MODES.map((m) => (
              <label key={m.value} className="flex cursor-pointer items-center gap-2">
                <input
                  type="radio"
                  name="suwayomi-auth"
                  value={m.value}
                  checked={authMode === m.value}
                  className="size-4 accent-[var(--color-primary)]"
                  onChange={() => {
                    setAuthMode(m.value);
                    dirty();
                  }}
                />
                {m.label}
              </label>
            ))}
          </div>
        </Field>

        {authMode !== 'none' && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Username" htmlFor="suwayomi-username">
              <ObInput
                id="suwayomi-username"
                value={username}
                onChange={(v) => {
                  setUsername(v);
                  dirty();
                }}
                mono
                disabled={saving}
              />
            </Field>
            <Field label="Password" htmlFor="suwayomi-password">
              <ObInput
                id="suwayomi-password"
                type="password"
                value={password}
                onChange={(v) => {
                  setPassword(v);
                  dirty();
                }}
                placeholder={initial.password ? 'Unchanged (leave blank to keep)' : ''}
                autoComplete="new-password"
                disabled={saving}
              />
            </Field>
          </div>
        )}
      </fieldset>

      {test.kind === 'testing' && (
        <StatusLine tone="muted">
          <Loader2 className="mt-0.5 size-3.5 animate-spin" aria-hidden /> Testing connection...
        </StatusLine>
      )}
      {test.kind === 'ok' && (
        <StatusLine tone="ok">
          <Check className="mt-0.5 size-3.5" strokeWidth={2.4} aria-hidden /> Connection OK -{' '}
          {test.message}
          {test.warn && ' (turn on "Download as CBZ" in Suwayomi)'}
        </StatusLine>
      )}
      {test.kind === 'err' && (
        <StatusLine tone="err">
          <AlertTriangle className="mt-0.5 size-3.5" aria-hidden /> {test.message}
        </StatusLine>
      )}
      {saveError && (
        <StatusLine tone="err">
          <AlertTriangle className="mt-0.5 size-3.5" aria-hidden /> {saveError}
        </StatusLine>
      )}
      {saved && !saveError && (
        <StatusLine tone="ok">
          <Check className="mt-0.5 size-3.5" strokeWidth={2.4} aria-hidden /> Settings saved
        </StatusLine>
      )}

      {saved && sources.data && sources.data.length > 0 && (
        <Field
          label="Preferred sources"
          hint="Searched in this order when linking series. Optional."
        >
          <fieldset disabled={saving} className="contents">
            <PreferredSourcesPicker
              value={preferred}
              sources={sources.data}
              onChange={(next) => {
                if (saving) return;
                setPreferred(next);
                void persist(next, true);
              }}
            />
          </fieldset>
        </Field>
      )}

      <div className="flex flex-wrap gap-2">
        <ObBtn
          variant="outline"
          loading={test.kind === 'testing'}
          disabled={baseUrl.trim() === ''}
          onClick={() => void runTest()}
        >
          Test connection
        </ObBtn>
        <ObBtn
          variant="outline"
          loading={saving}
          disabled={baseUrl.trim() === ''}
          onClick={() => void persist(preferred)}
        >
          {saved ? 'Saved' : 'Save Suwayomi'}
        </ObBtn>
      </div>
    </div>
  );
}
