'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowUpRight, CircleCheck, Link2, Loader2, RefreshCw, XCircle, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  CardBody,
  Conn,
  NumIn,
  Row,
  SaveBar,
  Secret,
  SegEnd,
  SettingsCard,
  StatusPill,
  TextIn,
  Toggle,
  useConnCheck,
} from '@/components/settings/ui';
import {
  SUWAYOMI_KEYS,
  fetchPendingLinkCount,
  getSuwayomiSources,
  saveSuwayomiSettings,
  testSuwayomiConnection,
  waitForJob,
  type SuwayomiAuthMode,
  type SuwayomiPreferredSource,
  type SuwayomiSettings,
  type SuwayomiTestResult,
} from '@/components/suwayomi/api';
import { PreferredSourcesPicker } from './PreferredSourcesPicker';

type Props = { initial: SuwayomiSettings };

function originOf(url: string): string | null {
  try {
    return new URL(url.trim()).origin;
  } catch {
    return null;
  }
}

/** A whole number within [min, max]. */
function inRange(n: number, min: number, max: number): boolean {
  return Number.isInteger(n) && n >= min && n <= max;
}

function connDetail(r: SuwayomiTestResult): string {
  return `${r.version} · ${r.sourceCount} sources`;
}

export function SuwayomiForm({ initial }: Props): React.JSX.Element {
  const qc = useQueryClient();
  const router = useRouter();
  // Saved baseline; re-set on a successful save.
  const [saved, setSaved] = useState({
    enabled: initial.enabled,
    baseUrl: initial.baseUrl,
    authMode: initial.authMode,
    username: initial.username,
    hasPassword: initial.password.length > 0,
    preferredSources: initial.preferredSources,
    maxEnqueuePerSeriesPerCycle: initial.maxEnqueuePerSeriesPerCycle,
    maxConcurrentDownloads: initial.maxConcurrentDownloads,
  });
  const [enabled, setEnabled] = useState(initial.enabled);
  const [baseUrl, setBaseUrl] = useState(initial.baseUrl);
  const [authMode, setAuthMode] = useState<SuwayomiAuthMode>(initial.authMode);
  const [username, setUsername] = useState(initial.username);
  const [password, setPassword] = useState(''); // never pre-filled; '' keeps the stored one
  const [preferred, setPreferred] = useState<SuwayomiPreferredSource[]>(initial.preferredSources);
  const [perCycle, setPerCycle] = useState(initial.maxEnqueuePerSeriesPerCycle);
  const [concurrent, setConcurrent] = useState(initial.maxConcurrentDownloads);
  const [testResult, setTestResult] = useState<
    { kind: 'ok'; data: SuwayomiTestResult } | { kind: 'error'; message: string } | null
  >(null);

  const dirty =
    enabled !== saved.enabled ||
    baseUrl !== saved.baseUrl ||
    authMode !== saved.authMode ||
    username !== saved.username ||
    password.length > 0 ||
    perCycle !== saved.maxEnqueuePerSeriesPerCycle ||
    concurrent !== saved.maxConcurrentDownloads ||
    JSON.stringify(preferred) !== JSON.stringify(saved.preferredSources);

  const limitsValid = inRange(perCycle, 1, 100) && inRange(concurrent, 1, 50);

  const savedOrigin = originOf(saved.baseUrl);
  const originChanged = originOf(baseUrl) !== savedOrigin;
  // The server drops the stored password when the origin changes and the field is blank.
  const passwordStored = saved.hasPassword && !originChanged;
  const showPasswordHint =
    authMode !== 'none' && saved.hasPassword && password.length === 0 && originChanged;

  const configured = saved.enabled && saved.baseUrl !== '';
  // Sources come from the saved connection, whether Suwayomi is on or off.
  const connectionSaved = saved.baseUrl !== '';

  const sources = useQuery({
    queryKey: SUWAYOMI_KEYS.sources,
    enabled: connectionSaved,
    queryFn: getSuwayomiSources,
  });
  const pending = useQuery({
    queryKey: SUWAYOMI_KEYS.pendingCount,
    enabled: configured,
    queryFn: fetchPendingLinkCount,
  });

  function testBody(): Parameters<typeof testSuwayomiConnection>[0] {
    return {
      baseUrl: baseUrl.trim(),
      authMode,
      username: authMode === 'none' ? '' : username,
      // A blank password is omitted so the server uses the stored one.
      ...(authMode !== 'none' && password.length > 0 ? { password } : {}),
    };
  }

  // Each test is tagged with a generation; editing a connection field bumps it,
  // so a response about settings that are no longer shown is discarded.
  const testGen = useRef(0);

  // Status in the card header: checked automatically while enabled with a URL.
  // Like the Test button, a result for settings that were since edited is
  // dropped (the promise is left pending so the hook never applies it).
  const conn = useConnCheck(
    enabled && baseUrl.trim() !== '',
    async () => {
      const gen = testGen.current;
      const stale = (): boolean => gen !== testGen.current;
      try {
        const r = await testSuwayomiConnection(testBody());
        if (stale()) return new Promise<never>(() => undefined);
        return connDetail(r);
      } catch (e) {
        if (stale()) return new Promise<never>(() => undefined);
        throw e;
      }
    },
    { auto: true },
  );

  // Everything the PUT sends, snapshotted at submit time so edits made while
  // it is in flight neither change the request nor become the saved baseline.
  type Submitted = {
    body: SuwayomiSettings;
    keepsStoredPassword: boolean;
    /** The username field as typed (the body blanks it for mode None). */
    typedUsername: string;
  };

  const save = useMutation({
    mutationFn: (v: Submitted) => saveSuwayomiSettings(v.body),
    onSuccess: (data, v) => {
      const b = v.body;
      setSaved({
        enabled: b.enabled,
        baseUrl: b.baseUrl,
        authMode: b.authMode,
        username: v.typedUsername,
        hasPassword: b.password.length > 0 || v.keepsStoredPassword,
        preferredSources: b.preferredSources,
        maxEnqueuePerSeriesPerCycle: b.maxEnqueuePerSeriesPerCycle,
        maxConcurrentDownloads: b.maxConcurrentDownloads,
      });
      // Clear the field only if it still holds what was sent.
      setPassword((cur) => (cur === b.password ? '' : cur));
      toast.success('Saved');
      void qc.invalidateQueries({ queryKey: SUWAYOMI_KEYS.settings });
      void qc.invalidateQueries({ queryKey: SUWAYOMI_KEYS.sources });
      // Server-rendered gates (series page, dashboard banner, links page) read
      // the settings; refresh the router cache so Back doesn't show stale ones.
      router.refresh();
      // The save may have queued a proposal pass; when it finishes the pending
      // count, link lists and every series' link card can have changed. Fire and
      // forget: a failed or slow pass is ignored.
      if (data.proposeJobId != null) {
        void waitForJob(data.proposeJobId).then((r) => {
          if (r.outcome !== 'completed') return;
          void qc.invalidateQueries({ queryKey: SUWAYOMI_KEYS.linksPrefix });
          void qc.invalidateQueries({ queryKey: SUWAYOMI_KEYS.seriesLinkPrefix });
        });
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function submit(): void {
    if (!limitsValid) {
      toast.error('Fix the limits before saving');
      return;
    }
    const sentPassword = authMode === 'none' ? '' : password;
    // The server keeps the stored password for a same-origin blank and clears
    // it for a new origin (mirrors PUT /api/settings/suwayomi).
    const keepsStoredPassword = sentPassword.length === 0 && !originChanged && saved.hasPassword;
    save.mutate({
      keepsStoredPassword,
      typedUsername: username,
      body: {
        enabled,
        baseUrl: baseUrl.trim(),
        authMode,
        username: authMode === 'none' ? '' : username,
        password: sentPassword,
        preferredSources: preferred,
        maxEnqueuePerSeriesPerCycle: perCycle,
        maxConcurrentDownloads: concurrent,
      },
    });
  }

  function clearTest(): void {
    testGen.current++;
    setTestResult(null);
    test.reset();
    conn.onState('idle');
  }

  const test = useMutation({
    mutationFn: (_gen: number) => testSuwayomiConnection(testBody()),
    onSuccess: (data, gen) => {
      if (gen !== testGen.current) return;
      setTestResult({ kind: 'ok', data });
      conn.onState('ok', connDetail(data));
    },
    onError: (e: Error, gen) => {
      if (gen !== testGen.current) return;
      setTestResult({ kind: 'error', message: e.message });
      conn.onState('fail', e.message);
    },
  });

  function discard(): void {
    setEnabled(saved.enabled);
    setBaseUrl(saved.baseUrl);
    setAuthMode(saved.authMode);
    setUsername(saved.username);
    setPassword('');
    setPreferred(saved.preferredSources);
    setPerCycle(saved.maxEnqueuePerSeriesPerCycle);
    setConcurrent(saved.maxConcurrentDownloads);
    clearTest();
  }

  const pendingCount = configured ? (pending.data ?? 0) : 0;

  return (
    <>
      <SettingsCard
        title="Suwayomi"
        desc="Downloads manga and comic chapters as they come out online."
        icon={Link2}
        right={
          <>
            <Conn state={conn.state} word={conn.word} detail={conn.detail} />
            <Toggle
              id="suwayomi-enabled"
              label="Enable Suwayomi"
              on={enabled}
              onChange={setEnabled}
            />
          </>
        }
      >
        <Row label="Server URL" htmlFor="suwayomi-url">
          <TextIn
            id="suwayomi-url"
            mono
            value={baseUrl}
            onChange={(v) => {
              setBaseUrl(v);
              clearTest();
            }}
            placeholder="http://suwayomi:4567"
          />
        </Row>
        <Row
          label="Sign-in"
          help="Simple login is not supported. Use Basic auth or UI login in Suwayomi."
        >
          <SegEnd<SuwayomiAuthMode>
            label="Suwayomi sign-in"
            value={authMode}
            onChange={(v) => {
              setAuthMode(v);
              clearTest();
            }}
            options={[
              { v: 'none', l: 'None' },
              { v: 'basic', l: 'Basic auth' },
              { v: 'ui_login', l: 'UI login' },
            ]}
          />
        </Row>
        {authMode !== 'none' && (
          <>
            <Row label="Username" htmlFor="suwayomi-username">
              <TextIn
                id="suwayomi-username"
                value={username}
                onChange={(v) => {
                  setUsername(v);
                  clearTest();
                }}
                autoComplete="off"
              />
            </Row>
            <Row
              label="Password"
              help={
                showPasswordHint ? (
                  <span className="text-warn">A new server address needs the password again</span>
                ) : undefined
              }
            >
              <Secret
                id="suwayomi-password"
                label="Password"
                stored={passwordStored}
                value={password}
                onChange={(v) => {
                  setPassword(v);
                  clearTest();
                }}
              />
            </Row>
          </>
        )}
        <CardBody className="space-y-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9 rounded-lg px-3.5 text-[13px]"
            onClick={() => {
              setTestResult(null);
              conn.onState('testing');
              test.mutate(++testGen.current);
            }}
            disabled={test.isPending || baseUrl.trim() === ''}
          >
            {test.isPending ? (
              <Loader2 className="animate-spin" aria-hidden />
            ) : (
              <Zap aria-hidden />
            )}
            {test.isPending ? 'Testing...' : 'Test connection'}
          </Button>
          {testResult?.kind === 'ok' && (
            <div className="space-y-1 text-[13px]" role="status">
              <p className="inline-flex items-center gap-1.5 text-ok">
                <CircleCheck className="size-4" aria-hidden />
                <span>
                  Connected: Suwayomi <span className="font-mono">{testResult.data.version}</span>,{' '}
                  <span className="font-mono">{testResult.data.sourceCount}</span> sources
                </span>
              </p>
              {testResult.data.warning === 'enable-download-as-cbz' && (
                <p className="text-warn">
                  Turn on &quot;Download as CBZ&quot; in Suwayomi&apos;s settings
                </p>
              )}
            </div>
          )}
          {testResult?.kind === 'error' && (
            <p className="inline-flex items-center gap-1.5 text-[13px] text-err" role="alert">
              <XCircle className="size-4 shrink-0" aria-hidden />
              {testResult.message}
            </p>
          )}
        </CardBody>

        {!enabled && (
          <div className="border-t border-border px-5 py-3 text-[13px] text-muted-foreground">
            Off: these settings are saved but not used until you turn it on. Turn Suwayomi on to
            download chapters from online sources.
          </div>
        )}
        <CardBody>
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-[14px] font-medium text-foreground">Preferred sources</div>
              <div className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">
                Searched in this order when bookkeeprr proposes series links. Install and update
                sources in Suwayomi itself.
              </div>
            </div>
            {connectionSaved && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void sources.refetch()}
                disabled={sources.isFetching}
              >
                <RefreshCw
                  aria-hidden
                  className={`size-4 ${sources.isFetching ? 'animate-spin' : ''}`}
                />
                Refresh sources
              </Button>
            )}
          </div>
          <div className="mt-3">
            {!connectionSaved ? (
              <p className="text-[13px] text-muted-foreground">
                Save a server URL to choose sources.
              </p>
            ) : sources.isPending ? (
              <p className="text-[13px] text-muted-foreground">Loading sources...</p>
            ) : sources.isError ? (
              <p className="text-[13px] text-err">{sources.error.message}</p>
            ) : (
              <PreferredSourcesPicker
                value={preferred}
                sources={sources.data}
                onChange={setPreferred}
              />
            )}
          </div>
        </CardBody>
        <Row
          label="Chapters per series each run"
          help="How many new chapters to queue for one series at once (1 to 100)."
        >
          <NumIn
            id="suwayomi-per-cycle"
            label="Chapters queued per series each cycle"
            value={perCycle}
            onChange={setPerCycle}
            min={1}
            max={100}
          />
        </Row>
        <Row label="Downloads at the same time" help="Concurrent Suwayomi downloads (1 to 50).">
          <NumIn
            id="suwayomi-concurrent"
            label="Concurrent Suwayomi downloads"
            value={concurrent}
            onChange={setConcurrent}
            min={1}
            max={50}
          />
        </Row>
        <Row
          label="Series links"
          help="Each series is matched to a title on your Suwayomi server before chapters download."
        >
          <div className="flex flex-wrap items-center gap-2 md:justify-end">
            {pendingCount > 0 && (
              <StatusPill tone="warn">
                {pendingCount} {pendingCount === 1 ? 'needs' : 'need'} review
              </StatusPill>
            )}
            <Button asChild variant="outline" size="sm">
              <Link href="/settings/suwayomi/links">
                <ArrowUpRight aria-hidden />
                Review links
              </Link>
            </Button>
          </div>
        </Row>
      </SettingsCard>
      <SaveBar
        dirty={dirty}
        onDiscard={discard}
        onSave={submit}
        saving={save.isPending}
        error={limitsValid ? null : 'Limits must be whole numbers in range'}
      />
    </>
  );
}
