'use client';

import { useRef, useState, useSyncExternalStore } from 'react';
import { ArrowLeft, ArrowRight, Rocket } from 'lucide-react';
import { CoverWall } from '@bookkeeprr/ui';
import { QueryProvider } from '@/components/QueryProvider';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api-fetch';
import type { FirstRunPaths, PathStatus } from '@/server/first-run/paths';
import type { SuwayomiSettings } from '@/components/suwayomi/api';
import { StepProgress, StepRail } from './StepRail';
import { WelcomeStep } from './steps/WelcomeStep';
import { AccountStep, accountBlockedReason, type AccountDraft } from './steps/AccountStep';
import { StorageStep, storageBlockedReason, type StorageState } from './steps/StorageStep';
import { DownloadsStep } from './steps/DownloadsStep';
import type { QbtInitial } from './steps/QbtStep';
import { LaunchStep, type LaunchRow } from './steps/LaunchStep';
import { AllSet } from './steps/AllSet';

type Props = {
  adminExists: boolean;
  /** The signed-in admin's username, when an admin already exists. */
  adminName?: string | null;
  paths: FirstRunPaths;
  qbtInitial: QbtInitial;
  suwayomiInitial: SuwayomiSettings;
  suwayomiSaved: boolean;
  /** The server sets BOOKKEEPRR_SETUP_TOKEN: the account step asks for it. */
  setupTokenRequired?: boolean;
};

const WELCOME = 0;
const ACCOUNT = 1;
const STORAGE = 2;
const DOWNLOADS = 3;
const LAUNCH = 4;

/** "alice@example.com" -> "alice" for the greeting. */
function greetingName(name: string | null): string | null {
  if (name === null || name.length === 0) return null;
  const at = name.indexOf('@');
  return at > 0 ? name.slice(0, at) : name;
}

function subscribeNever(): () => void {
  return () => undefined;
}

export function OnboardingStage({
  adminExists,
  adminName = null,
  paths: initialPaths,
  qbtInitial: qbtLoaded,
  suwayomiInitial: suwayomiLoaded,
  suwayomiSaved: suwayomiSavedInitial,
  setupTokenRequired = false,
}: Props): React.JSX.Element {
  // Reload mid-wizard with an admin already made: Welcome and Account are done.
  // False on the server render and until React hydrates, so the primary button
  // is disabled instead of silently swallowing a click that lands too early.
  const hydrated = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
  const [step, setStep] = useState(adminExists ? STORAGE : WELCOME);
  const [done, setDone] = useState<Set<number>>(
    () => new Set(adminExists ? [WELCOME, ACCOUNT] : []),
  );
  const [launched, setLaunched] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);

  // Your account
  const [created, setCreated] = useState<{ email: string | null } | null>(
    adminExists ? { email: adminName } : null,
  );
  const [draft, setDraft] = useState<AccountDraft>({ email: '', password: '', confirm: '' });
  const [accountError, setAccountError] = useState<string | null>(null);

  // Storage
  const [storage, setStorage] = useState<StorageState>({
    paths: initialPaths,
    mediaInput: initialPaths.mediaRoot.path,
    checkedPath: initialPaths.mediaRoot.path,
    checking: false,
  });
  // The library path the server holds (env-set, saved, or its default). The
  // field is "dirty" while it differs, and is saved whenever Storage is left.
  const [savedMedia, setSavedMedia] = useState(initialPaths.mediaRoot.path);
  const mediaDirty = !storage.paths.mediaEnvSet && storage.mediaInput.trim() !== savedMedia;

  // Downloads. The last values the server accepted: the client cards remount
  // when the user steps away and back, and must start from these.
  const [qbtInitial, setQbtInitial] = useState(qbtLoaded);
  const [suwayomiInitial, setSuwayomiInitial] = useState(suwayomiLoaded);
  const [qbtSaved, setQbtSaved] = useState(
    qbtLoaded.host.length > 0 && qbtLoaded.username.length > 0,
  );
  const [suwayomiSaved, setSuwayomiSaved] = useState(suwayomiSavedInitial);
  const [suwayomiOn, setSuwayomiOn] = useState(suwayomiSavedInitial);

  // Launch
  const [launchError, setLaunchError] = useState<string | null>(null);

  function showStep(i: number): void {
    setStep(i);
    scrollRef.current?.scrollTo?.({ top: 0 });
  }

  /** Move to another step. Leaving Storage (rail, Back, Edit) saves a checked,
   *  edited library folder first so it is never silently dropped; an
   *  unchecked one is left for the Launch gate to flag. */
  function goStep(i: number): void {
    if (busy) return;
    if (step === STORAGE && i !== STORAGE && mediaDirty && storageBlockedReason(storage) === null) {
      void run(
        async () => {
          if (await saveMediaRoot()) showStep(i);
        },
        () => undefined,
      );
      return;
    }
    showStep(i);
  }

  function advance(): void {
    setDone((d) => new Set([...d, step]));
    showStep(Math.min(LAUNCH, step + 1));
  }

  const downloadsBlocked =
    !qbtSaved && !suwayomiSaved ? 'Connect at least one download client' : null;
  let blocked: string | null = null;
  if (step === ACCOUNT && created === null)
    blocked = accountBlockedReason(draft, setupTokenRequired);
  else if (step === STORAGE) blocked = storageBlockedReason(storage);
  else if (step === DOWNLOADS) blocked = downloadsBlocked;
  else if (step === LAUNCH) blocked = storageBlockedReason(storage) ?? downloadsBlocked;

  async function createAdmin(): Promise<void> {
    setAccountError(null);
    const email = draft.email.trim();
    const r = await fetch('/api/auth/register-first-admin', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email,
        password: draft.password,
        ...(setupTokenRequired ? { setupToken: (draft.setupToken ?? '').trim() } : {}),
      }),
    });
    if (!r.ok) {
      const b = (await r.json().catch(() => ({}))) as { message?: string };
      setAccountError(b.message ?? `Could not create the account (HTTP ${r.status}).`);
      return;
    }
    setCreated({ email });
    setDraft({ email, password: '', confirm: '' });
    advance();
  }

  async function checkMedia(): Promise<void> {
    const candidate = storage.mediaInput.trim();
    setStorage((s) => ({ ...s, mediaInput: candidate, checking: true }));
    try {
      const r = await apiFetch(
        `/api/first-run/check-paths?mediaRoot=${encodeURIComponent(candidate)}`,
      );
      if (r.ok) {
        const next = (await r.json()) as FirstRunPaths;
        setStorage((s) => ({ ...s, paths: next, checkedPath: candidate, checking: false }));
        return;
      }
    } catch {
      // fall through: leave it unchecked
    }
    setStorage((s) => ({ ...s, checking: false }));
  }

  async function saveMediaRoot(): Promise<boolean> {
    if (storage.paths.mediaEnvSet) return true;
    const path = storage.mediaInput.trim();
    const r = await apiFetch('/api/first-run/media-root', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path }),
    });
    if (r.ok) {
      setSavedMedia(path);
      return true;
    }
    const b = (await r.json().catch(() => ({}))) as { status?: PathStatus };
    setStorage((s) => ({
      ...s,
      mediaInput: path,
      paths: {
        ...s.paths,
        mediaRoot: { path, status: b.status ?? 'not-writable' },
      },
      checkedPath: path,
    }));
    return false;
  }

  async function launch(): Promise<void> {
    setLaunchError(null);
    // Belt and braces: a checked library folder that was edited but somehow
    // not saved on leaving Storage is saved before setup is marked complete.
    if (mediaDirty && !(await saveMediaRoot())) {
      setLaunchError('Could not save the library folder. Go back to Storage and check it.');
      return;
    }
    const r = await apiFetch('/api/first-run/complete', { method: 'POST' });
    if (!r.ok) {
      setLaunchError(`Could not finish setup (HTTP ${r.status}). Try again.`);
      return;
    }
    setLaunched(true);
  }

  async function run(work: () => Promise<void>, onError: (msg: string) => void): Promise<void> {
    setBusy(true);
    try {
      await work();
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function onContinue(): void {
    if (blocked !== null || busy) return;
    if (step === ACCOUNT && created === null) {
      void run(createAdmin, setAccountError);
    } else if (step === STORAGE && !storage.paths.mediaEnvSet) {
      void run(
        async () => {
          if (await saveMediaRoot()) advance();
        },
        () => undefined,
      );
    } else if (step === LAUNCH) {
      void run(launch, setLaunchError);
    } else {
      advance();
    }
  }

  const { paths } = storage;
  const mediaPath = paths.mediaEnvSet ? paths.mediaRoot.path : storage.checkedPath;
  const launchRows: LaunchRow[] = [
    {
      label: 'Admin account',
      value: created?.email ?? 'Created',
      ok: created !== null,
      step: ACCOUNT,
    },
    {
      label: 'App data',
      value: `${paths.configDir.path} - ${paths.configDir.status === 'writable' ? 'writable' : 'not writable'}`,
      ok: paths.configDir.status === 'writable',
      step: STORAGE,
    },
    {
      label: 'Library folder',
      value: `${mediaPath} - ${paths.mediaRoot.status === 'writable' ? 'writable' : 'not writable'} - 5 content types`,
      ok: paths.mediaRoot.status === 'writable',
      step: STORAGE,
    },
    {
      label: 'qBittorrent',
      value: qbtSaved ? `${qbtInitial.host}:${qbtInitial.port} - saved` : 'Not set up',
      ok: qbtSaved,
      step: DOWNLOADS,
    },
    {
      label: 'Suwayomi',
      value: suwayomiSaved ? `${suwayomiInitial.baseUrl} - saved` : 'Not set up - optional',
      ok: suwayomiSaved,
      step: DOWNLOADS,
    },
  ];

  let panel: React.ReactNode;
  if (step === WELCOME) panel = <WelcomeStep />;
  else if (step === ACCOUNT)
    panel = (
      <AccountStep
        created={created}
        draft={draft}
        onDraft={setDraft}
        error={accountError}
        onSubmit={onContinue}
        setupTokenRequired={setupTokenRequired}
      />
    );
  else if (step === STORAGE)
    panel = (
      <StorageStep
        state={storage}
        onMediaInput={(v) => setStorage((s) => ({ ...s, mediaInput: v }))}
        onCheck={() => void checkMedia()}
      />
    );
  else if (step === DOWNLOADS)
    panel = (
      <DownloadsStep
        qbtInitial={qbtInitial}
        onQbtSavedChange={setQbtSaved}
        onQbtSaved={setQbtInitial}
        suwayomiOn={suwayomiOn}
        onSuwayomiOn={setSuwayomiOn}
        suwayomiInitial={suwayomiInitial}
        suwayomiSaved={suwayomiSaved}
        onSuwayomiSavedChange={setSuwayomiSaved}
        onSuwayomiSaved={setSuwayomiInitial}
      />
    );
  else panel = <LaunchStep rows={launchRows} onEdit={goStep} error={launchError} />;

  return (
    <QueryProvider>
      <div className="dark-stage relative min-h-dvh overflow-x-hidden bg-background text-foreground">
        <div className="fixed inset-0" aria-hidden>
          <CoverWall cols={12} perCol={10} responsive />
        </div>
        <div className="fixed inset-0 bg-background/90" aria-hidden />
        <div className="relative z-10 flex min-h-dvh items-center justify-center p-3 sm:p-4 md:p-8">
          {launched ? (
            <AllSet name={greetingName(created?.email ?? adminName)} />
          ) : (
            <div className="grid w-full min-w-0 max-w-[1100px] overflow-hidden rounded-3xl border border-border bg-card/95 shadow-2xl shadow-black/50 backdrop-blur md:grid-cols-[280px_minmax(0,1fr)]">
              <StepRail step={step} done={done} goStep={goStep} />
              <section className="flex min-w-0 flex-col md:min-h-[620px]">
                <StepProgress step={step} done={done} goStep={goStep} />
                <div ref={scrollRef} className="min-w-0 flex-1 p-5 sm:p-8 md:p-10">
                  {panel}
                </div>
                <footer className="flex flex-wrap items-center gap-3 border-t border-border bg-[var(--color-elevated)] px-5 py-4 sm:px-8 md:px-10">
                  {step > WELCOME ? (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => goStep(step - 1)}
                      className="h-10 text-muted-foreground"
                    >
                      <ArrowLeft aria-hidden /> Back
                    </Button>
                  ) : null}
                  <span
                    className="order-last w-full text-[13px] text-muted-foreground sm:order-none sm:ml-auto sm:w-auto sm:text-right"
                    aria-live="polite"
                    data-testid="blocked-reason"
                  >
                    {blocked}
                  </span>
                  <Button
                    type="button"
                    size="lg"
                    disabled={blocked !== null || !hydrated}
                    loading={busy}
                    onClick={onContinue}
                    className="ml-auto rounded-xl text-[15px] font-semibold sm:ml-0"
                  >
                    {step === LAUNCH ? (
                      <>
                        {!busy && <Rocket aria-hidden />}
                        {busy ? 'Saving...' : 'Launch bookkeeprr'}
                      </>
                    ) : (
                      <>
                        {step === WELCOME ? 'Get started' : 'Continue'}
                        <ArrowRight aria-hidden />
                      </>
                    )}
                  </Button>
                </footer>
              </section>
            </div>
          )}
        </div>
      </div>
    </QueryProvider>
  );
}
