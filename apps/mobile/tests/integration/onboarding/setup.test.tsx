import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Setup from '@/screens/onboarding/Setup';
import NotSetUp from '@/screens/onboarding/NotSetUp';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { AuthProvider, useAuth, type AuthState } from '@/auth/AuthContext';
import { useOnboarding } from '@/state/onboardingStore';
import { http, HttpResponse } from 'msw';
import { server } from '../../mocks/server';
import { knownDeviceStore } from '@/auth/known-device-store';
import { useConnectivity } from '@/state/connectivityStore';
import { clearSetupDraft, peekSetupDraft } from '@/state/setupDraft';

// Requests hit the shared MSW handlers (tests/mocks/onboarding-fixtures.ts):
// https://srv-new has no admin; only library paths under /media are writable.

const mockReplace = jest.fn();
const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
const mockDispatch = jest.fn();
const mockSetOptions = jest.fn();
type RemoveEvent = { data: { action: { type: string } }; preventDefault: () => void };
const mockRemoveListeners = new Set<(e: RemoveEvent) => void>();
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  return {
    ...actual,
    useNavigation: () => ({
      replace: mockReplace,
      navigate: mockNavigate,
      goBack: mockGoBack,
      dispatch: mockDispatch,
      setOptions: mockSetOptions,
      addListener: (name: string, fn: (e: RemoveEvent) => void) => {
        if (name !== 'beforeRemove') return () => undefined;
        mockRemoveListeners.add(fn);
        return () => mockRemoveListeners.delete(fn);
      },
    }),
  };
});

/** Fire a navigation remove (a back gesture / hardware back); true when blocked. */
async function fireBeforeRemove(type = 'GO_BACK'): Promise<boolean> {
  let prevented = false;
  const e = { data: { action: { type } }, preventDefault: () => (prevented = true) };
  await act(async () => mockRemoveListeners.forEach((fn) => fn(e)));
  return prevented;
}

let authState: AuthState = { status: 'loading' };
function AuthProbe() {
  authState = useAuth().state;
  return null;
}

beforeEach(() => {
  jest.clearAllMocks();
  authState = { status: 'loading' };
  useOnboarding.getState().reset();
  useOnboarding.getState().setServerUrl('https://srv-new');
  clearSetupDraft();
});

function tree(ui: React.ReactElement, qc: QueryClient) {
  return (
    <QueryClientProvider client={qc}>
      <ThemeProvider>
        <AuthProvider>
          <AuthProbe />
          {ui}
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

async function renderWith(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = await render(tree(ui, qc));
  return Object.assign(view, {
    /** Swap the screen under the same auth session (e.g. reopen the wizard). */
    swap: (next: React.ReactElement) => view.rerender(tree(next, qc)),
  });
}

const disabled = (id: string) => screen.getByTestId(id).props.accessibilityState?.disabled;

it('NotSetUp explains the server and offers setup here or another server', async () => {
  await renderWith(<NotSetUp />);
  expect(screen.getByText("This server isn't set up yet")).toBeTruthy();
  expect(screen.getByText('srv-new')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('btn-setup-here'));
  expect(mockNavigate).toHaveBeenCalledWith('Setup');
  await fireEvent.press(screen.getByTestId('btn-different-server'));
  expect(mockGoBack).toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId('btn-not-set-up-sign-in'));
  expect(mockNavigate).toHaveBeenCalledWith('SignIn');
});

it('judges the email only after the field is left, not while typing', async () => {
  await renderWith(<Setup />);
  await fireEvent.changeText(screen.getByTestId('input-setup-email'), 'owner');
  expect(screen.queryByText('Enter a valid email address.')).toBeNull();
  await fireEvent(screen.getByTestId('input-setup-email'), 'blur');
  expect(screen.getByText('Enter a valid email address.')).toBeTruthy();
});

it('walks account -> storage -> downloads -> review -> launch', async () => {
  await renderWith(<Setup />);
  // Step 1: account. Continue waits for a valid email + matching 8+ password.
  expect(screen.getByTestId('screen-setup-1')).toBeTruthy();
  expect(disabled('btn-setup-continue')).toBe(true);
  expect(screen.getByTestId('setup-why')).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId('input-setup-email'), 'owner@example.com');
  await fireEvent.changeText(screen.getByTestId('input-setup-password'), 'Correct-horse1');
  await fireEvent.changeText(screen.getByTestId('input-setup-confirm'), 'Correct-horse1');
  await waitFor(() => expect(disabled('btn-setup-continue')).toBeFalsy());
  await fireEvent.press(screen.getByTestId('btn-setup-continue'));

  // The admin exists and the app holds its token now.
  await screen.findByTestId('screen-setup-2');
  expect(authState.status).toBe('authenticated');
  expect(mockReplace).not.toHaveBeenCalled();

  // Step 2: storage. /media is writable; an unchecked edit blocks Continue.
  await waitFor(() => expect(screen.getByTestId('input-setup-media').props.value).toBe('/media'));
  await waitFor(() => expect(disabled('btn-setup-continue')).toBeFalsy());
  await fireEvent.changeText(screen.getByTestId('input-setup-media'), '/data');
  expect(disabled('btn-setup-continue')).toBe(true);
  expect(screen.getByText('Check the library folder first.')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('btn-setup-check'));
  expect(await screen.findByText(/\/data doesn't exist/)).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId('input-setup-media'), '/media/library');
  await fireEvent.press(screen.getByTestId('btn-setup-check'));
  await waitFor(() => expect(disabled('btn-setup-continue')).toBeFalsy());
  await fireEvent.press(screen.getByTestId('btn-setup-continue'));

  // Step 3: downloads. Needs one connected client.
  await screen.findByTestId('screen-setup-3');
  expect(disabled('btn-setup-continue')).toBe(true);
  await fireEvent.press(screen.getByTestId('btn-qbt-test'));
  expect(await screen.findByTestId('btn-qbt-test-ok')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('toggle-suwayomi'));
  await fireEvent.press(screen.getByTestId('btn-suwayomi-test'));
  expect(await screen.findByText('Connected · 4 sources')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('btn-setup-continue'));

  // Step 4: review, then launch.
  await screen.findByTestId('screen-setup-4');
  expect(screen.getByText('owner@example.com')).toBeTruthy();
  expect(screen.getByText('/media/library · 5 types')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('btn-setup-launch'));
  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('Connected'));
});

it('a server that already has an admin points to sign-in', async () => {
  useOnboarding.getState().setServerUrl('https://srv');
  await renderWith(<Setup />);
  await fireEvent.changeText(screen.getByTestId('input-setup-email'), 'owner@example.com');
  await fireEvent.changeText(screen.getByTestId('input-setup-password'), 'Correct-horse1');
  await fireEvent.changeText(screen.getByTestId('input-setup-confirm'), 'Correct-horse1');
  await fireEvent.press(screen.getByTestId('btn-setup-continue'));
  expect(await screen.findByTestId('setup-account-error')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('btn-setup-sign-in'));
  expect(mockReplace).toHaveBeenCalledWith('SignIn');
});

it("the torrent client step shows the server's readable 400 message", async () => {
  server.use(
    http.post('https://srv-new/api/torrent-client/test', () =>
      HttpResponse.json(
        {
          error:
            'host: host must not contain credentials (use the username/password fields instead)',
        },
        { status: 400 },
      ),
    ),
  );
  await renderWith(<Setup />);
  await fireEvent.changeText(screen.getByTestId('input-setup-email'), 'owner@example.com');
  await fireEvent.changeText(screen.getByTestId('input-setup-password'), 'Correct-horse1');
  await fireEvent.changeText(screen.getByTestId('input-setup-confirm'), 'Correct-horse1');
  await waitFor(() => expect(disabled('btn-setup-continue')).toBeFalsy());
  await fireEvent.press(screen.getByTestId('btn-setup-continue'));
  await screen.findByTestId('screen-setup-2');
  await waitFor(() => expect(disabled('btn-setup-continue')).toBeFalsy());
  await fireEvent.press(screen.getByTestId('btn-setup-continue'));
  await screen.findByTestId('screen-setup-3');
  await fireEvent.changeText(screen.getByTestId('input-qbt-host'), 'admin:pw@qbt');
  await fireEvent.press(screen.getByTestId('btn-qbt-test'));
  expect(await screen.findByText(/use the username\/password fields/)).toBeTruthy();
});

it('the torrent client step can connect rTorrent, and the review names it', async () => {
  const seen: { test: Record<string, unknown> | null; put: Record<string, unknown> | null } = {
    test: null,
    put: null,
  };
  server.use(
    http.post('https://srv-new/api/torrent-client/test', async ({ request }) => {
      seen.test = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ok: true, version: 'rTorrent 0.9.8' });
    }),
    http.put('https://srv-new/api/settings/torrent-client', async ({ request }) => {
      seen.put = (await request.json()) as Record<string, unknown>;
      return HttpResponse.json({ ok: true, cleared: 0, clearErrors: [] });
    }),
  );
  await renderWith(<Setup />);
  await fireEvent.changeText(screen.getByTestId('input-setup-email'), 'owner@example.com');
  await fireEvent.changeText(screen.getByTestId('input-setup-password'), 'Correct-horse1');
  await fireEvent.changeText(screen.getByTestId('input-setup-confirm'), 'Correct-horse1');
  await waitFor(() => expect(disabled('btn-setup-continue')).toBeFalsy());
  await fireEvent.press(screen.getByTestId('btn-setup-continue'));
  await screen.findByTestId('screen-setup-2');
  await waitFor(() => expect(disabled('btn-setup-continue')).toBeFalsy());
  await fireEvent.press(screen.getByTestId('btn-setup-continue'));
  await screen.findByTestId('screen-setup-3');

  // qBittorrent is the default; rTorrent swaps the fields.
  expect(screen.getByTestId('input-qbt-host')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('setup-client-rtorrent'));
  expect(screen.queryByTestId('input-qbt-host')).toBeNull();
  await fireEvent.changeText(screen.getByTestId('input-rt-url'), 'http://rt.lan:8000/RPC2');
  await fireEvent.press(screen.getByTestId('btn-qbt-test'));
  expect(await screen.findByTestId('btn-qbt-test-ok')).toBeTruthy();
  expect(seen.test).toEqual({
    kind: 'rtorrent',
    url: 'http://rt.lan:8000/RPC2',
    username: '',
    password: '',
  });
  // Saved into the whole setting, with rTorrent active.
  expect(seen.put).toMatchObject({
    kind: 'rtorrent',
    rtorrent: { url: 'http://rt.lan:8000/RPC2', username: '', password: '' },
    downloadDir: '',
    pathMappings: [],
  });

  await fireEvent.press(screen.getByTestId('btn-setup-continue'));
  await screen.findByTestId('screen-setup-4');
  expect(screen.getByText('Torrent client')).toBeTruthy();
  expect(screen.getByText(/rTorrent · /)).toBeTruthy();
});

it('a failed folder check stops, shows the error and retries on demand', async () => {
  let calls = 0;
  let fail = true;
  server.use(
    http.get('https://srv-new/api/first-run/check-paths', () => {
      calls += 1;
      if (fail) return HttpResponse.json({ error: 'boom' }, { status: 500 });
      return HttpResponse.json({
        configDir: { path: '/config', status: 'writable' },
        mediaRoot: { path: '/media', status: 'writable' },
        configEnvSet: true,
        mediaEnvSet: false,
      });
    }),
  );
  await renderWith(<Setup />);
  await fireEvent.changeText(screen.getByTestId('input-setup-email'), 'owner@example.com');
  await fireEvent.changeText(screen.getByTestId('input-setup-password'), 'Correct-horse1');
  await fireEvent.changeText(screen.getByTestId('input-setup-confirm'), 'Correct-horse1');
  await waitFor(() => expect(disabled('btn-setup-continue')).toBeFalsy());
  await fireEvent.press(screen.getByTestId('btn-setup-continue'));
  await screen.findByTestId('screen-setup-2');

  expect(await screen.findByTestId('setup-storage-error')).toBeTruthy();
  // Give a runaway effect the chance to loop: it must not.
  await new Promise((r) => setTimeout(r, 200));
  expect(calls).toBe(1);

  fail = false;
  await fireEvent.press(screen.getByTestId('btn-setup-retry-paths'));
  await waitFor(() => expect(screen.getByTestId('input-setup-media').props.value).toBe('/media'));
  expect(calls).toBe(2);
  expect(screen.queryByTestId('setup-storage-error')).toBeNull();
});

async function createAdmin() {
  await fireEvent.changeText(screen.getByTestId('input-setup-email'), 'owner@example.com');
  await fireEvent.changeText(screen.getByTestId('input-setup-password'), 'Correct-horse1');
  await fireEvent.changeText(screen.getByTestId('input-setup-confirm'), 'Correct-horse1');
  await waitFor(() => expect(disabled('btn-setup-continue')).toBeFalsy());
  await fireEvent.press(screen.getByTestId('btn-setup-continue'));
  await screen.findByTestId('screen-setup-2');
}

it('after the admin exists, leaving from the first step asks first', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await renderWith(<Setup />);
  // Before the account exists, back just leaves.
  expect(await fireBeforeRemove()).toBe(false);
  await createAdmin();
  // The iOS swipe-back is a native dismiss nothing can confirm: it's off now.
  expect(mockSetOptions).toHaveBeenLastCalledWith({ gestureEnabled: false });
  // Back walks to the account step...
  expect(await fireBeforeRemove()).toBe(true);
  await screen.findByTestId('screen-setup-1');
  // ...and from there it asks before leaving.
  expect(await fireBeforeRemove()).toBe(true);
  expect(alert).toHaveBeenCalledTimes(1);
  const buttons = alert.mock.calls[0]![2]!;
  expect(buttons.map((b) => b.text)).toEqual(['Keep setting up', 'Leave']);
  await act(async () => buttons[1]!.onPress?.());
  expect(mockDispatch).toHaveBeenCalledWith({ type: 'GO_BACK' });
  // The on-screen back button asks too.
  await fireEvent.press(screen.getByTestId('onb-back'));
  expect(alert).toHaveBeenCalledTimes(2);
  expect(mockGoBack).not.toHaveBeenCalled();
  await act(async () => alert.mock.calls[1]![2]![1]!.onPress?.());
  expect(mockGoBack).toHaveBeenCalled();
  alert.mockRestore();
});

it('unmounting the wizard turns swipe-back on again', async () => {
  const view = await renderWith(<Setup />);
  await createAdmin();
  expect(mockSetOptions).toHaveBeenLastCalledWith({ gestureEnabled: false });
  await view.unmount();
  expect(mockSetOptions).toHaveBeenLastCalledWith({ gestureEnabled: true });
});

it('reopening the wizard as the signed-in admin resumes at storage', async () => {
  server.use(
    http.get('https://srv-new/api/mobile/me', () =>
      HttpResponse.json({
        id: 1,
        username: 'owner',
        email: 'owner@example.com',
        displayName: null,
        role: 'admin',
      }),
    ),
  );
  const view = await renderWith(<Setup key="first" />);
  await createAdmin();
  // Back out of the wizard, then open it again in the same session.
  clearSetupDraft(); // leaving the wizard forgets its draft
  await view.swap(<Setup key="again" />);
  expect(await screen.findByTestId('screen-setup-2')).toBeTruthy();
  await waitFor(() => expect(screen.getByTestId('input-setup-media').props.value).toBe('/media'));
  // The account step shows who is signed in instead of a form that would 409.
  await fireEvent.press(screen.getByTestId('onb-back'));
  await screen.findByTestId('screen-setup-1');
  expect(screen.getByTestId('setup-account-done')).toBeTruthy();
  expect(screen.getByText(/owner@example\.com/)).toBeTruthy();
  expect(screen.queryByTestId('input-setup-email')).toBeNull();
});

// Android draws onboarding edge-to-edge with no keyboard avoidance, so the
// keyboard can cover the footer: every Setup field moves on or acts with Return.
it('the Return key checks the folder and tests the download clients', async () => {
  await renderWith(<Setup />);
  await createAdmin();
  await waitFor(() => expect(screen.getByTestId('input-setup-media').props.value).toBe('/media'));
  await fireEvent.changeText(screen.getByTestId('input-setup-media'), '/data');
  await fireEvent(screen.getByTestId('input-setup-media'), 'submitEditing');
  expect(await screen.findByText(/\/data doesn't exist/)).toBeTruthy();
  await fireEvent.changeText(screen.getByTestId('input-setup-media'), '/media/library');
  await fireEvent(screen.getByTestId('input-setup-media'), 'submitEditing');
  await waitFor(() => expect(disabled('btn-setup-continue')).toBeFalsy());
  // Checked and writable: Return continues.
  await fireEvent(screen.getByTestId('input-setup-media'), 'submitEditing');
  await screen.findByTestId('screen-setup-3');

  for (const id of ['input-qbt-host', 'input-qbt-port', 'input-qbt-user']) {
    expect(screen.getByTestId(id).props.returnKeyType).toBe('next');
  }
  await fireEvent(screen.getByTestId('input-qbt-password'), 'submitEditing');
  expect(await screen.findByTestId('btn-qbt-test-ok')).toBeTruthy();
  await fireEvent.press(screen.getByTestId('toggle-suwayomi'));
  await fireEvent(screen.getByTestId('input-suwayomi-url'), 'submitEditing');
  expect(await screen.findByText('Connected · 4 sources')).toBeTruthy();
});

it('Return on the folder field waits for a running check', async () => {
  await renderWith(<Setup />);
  await createAdmin();
  await waitFor(() => expect(screen.getByTestId('input-setup-media').props.value).toBe('/media'));
  const checks: string[] = [];
  let release: () => void = () => undefined;
  server.use(
    http.get('https://srv-new/api/first-run/check-paths', async ({ request }) => {
      const root = new URL(request.url).searchParams.get('mediaRoot') ?? '';
      checks.push(root);
      await new Promise<void>((r) => (release = r));
      return HttpResponse.json({
        configDir: { path: '/config', status: 'writable' },
        mediaRoot: { path: root, status: 'writable' },
        configEnvSet: true,
        mediaEnvSet: false,
      });
    }),
  );
  await fireEvent.changeText(screen.getByTestId('input-setup-media'), '/media/books');
  await fireEvent(screen.getByTestId('input-setup-media'), 'submitEditing');
  await waitFor(() => expect(checks).toHaveLength(1));
  // Still checking: a second Return neither re-checks nor continues.
  await fireEvent(screen.getByTestId('input-setup-media'), 'submitEditing');
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
  expect(checks).toHaveLength(1);
  expect(screen.getByTestId('screen-setup-2')).toBeTruthy();
  await act(async () => release());
  await waitFor(() => expect(disabled('btn-setup-continue')).toBeFalsy());
});

it('the resume check keeps a known-device token the server hands out', async () => {
  let deviceHeader: string | null = 'unset';
  server.use(
    http.get('https://srv-new/api/mobile/me', ({ request }) => {
      deviceHeader = request.headers.get('X-Bookkeeprr-Device');
      return HttpResponse.json({
        id: 1,
        username: 'owner',
        email: 'owner@example.com',
        displayName: null,
        role: 'admin',
        knownDeviceToken: 'kd-123',
      });
    }),
  );
  // The Keychain behind the store is mocked; watch the store itself.
  const get = jest.spyOn(knownDeviceStore, 'get').mockResolvedValue(null);
  const save = jest.spyOn(knownDeviceStore, 'save').mockResolvedValue(undefined);
  const view = await renderWith(<Setup key="first" />);
  await createAdmin();
  clearSetupDraft(); // leaving the wizard forgets its draft
  await view.swap(<Setup key="again" />);
  await waitFor(() => expect(save).toHaveBeenCalledWith('https://srv-new', 'kd-123'));
  // None was stored yet, so none was sent.
  expect(deviceHeader).toBeNull();
  get.mockRestore();
  save.mockRestore();
});

describe('reopening the wizard while signed in, without resuming', () => {
  const me = (role: 'admin' | 'user') => ({
    id: 2,
    username: 'reader',
    email: 'reader@example.com',
    displayName: null,
    role,
  });

  /** Create the admin, then reopen the wizard in the same session. */
  async function reopen() {
    const view = await renderWith(<Setup key="first" />);
    await createAdmin();
    clearSetupDraft(); // leaving the wizard forgets its draft
    await view.swap(<Setup key="again" />);
  }

  /** Back on the account form, still signed in. */
  async function expectAccountForm() {
    expect(await screen.findByTestId('input-setup-email')).toBeTruthy();
    expect(screen.getByTestId('screen-setup-1')).toBeTruthy();
    expect(screen.queryByTestId('setup-account-done')).toBeNull();
    expect(authState.status).toBe('authenticated');
  }

  it('a non-admin gets the account form', async () => {
    server.use(http.get('https://srv-new/api/mobile/me', () => HttpResponse.json(me('user'))));
    await reopen();
    await expectAccountForm();
  });

  it.each([
    ['fails', 500],
    ['is forbidden', 403],
  ])('the identity check that %s does not sign out', async (_label, status) => {
    server.use(
      http.get('https://srv-new/api/mobile/me', () =>
        HttpResponse.json({ message: 'nope' }, { status }),
      ),
    );
    await reopen();
    await expectAccountForm();
  });

  it('signed in to a different server: no identity check, account form', async () => {
    let asked = false;
    server.use(
      http.get('*/api/mobile/me', () => {
        asked = true;
        return HttpResponse.json(me('admin'));
      }),
    );
    const view = await renderWith(<Setup key="first" />);
    await createAdmin();
    useOnboarding.getState().setServerUrl('https://srv-other');
    clearSetupDraft(); // leaving the wizard forgets its draft
    await view.swap(<Setup key="again" />);
    await expectAccountForm();
    expect(asked).toBe(false);
  });
});

it('a second Return while the account is being created sends one request', async () => {
  let registers = 0;
  let release: () => void = () => undefined;
  server.use(
    http.post('https://srv-new/api/mobile/auth/register-first-admin', async () => {
      registers += 1;
      await new Promise<void>((r) => (release = r));
      return HttpResponse.json(
        { token: 'tok-test', refreshToken: 'ref-test', expiresAt: '2026-08-25T00:00:00Z' },
        { status: 201 },
      );
    }),
  );
  await renderWith(<Setup />);
  await fireEvent.changeText(screen.getByTestId('input-setup-email'), 'owner@example.com');
  await fireEvent.changeText(screen.getByTestId('input-setup-password'), 'Correct-horse1');
  await fireEvent.changeText(screen.getByTestId('input-setup-confirm'), 'Correct-horse1');
  // Two Returns in the same tick both see the pre-submit state.
  await act(async () => {
    screen.getByTestId('input-setup-confirm').props.onSubmitEditing();
    screen.getByTestId('input-setup-confirm').props.onSubmitEditing();
  });
  await waitFor(() => expect(registers).toBe(1));
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
  expect(registers).toBe(1);
  await act(async () => release());
  await screen.findByTestId('screen-setup-2');
});

describe('an offline blip mid-wizard', () => {
  const blip = async () => {
    await act(async () => useConnectivity.setState({ deviceOnline: false }));
    expect(screen.queryByTestId(/^screen-setup-/)).toBeNull();
    await act(async () => useConnectivity.setState({ deviceOnline: true }));
  };

  it('comes back at the same step with the fields kept', async () => {
    await renderWith(<Setup />);
    await createAdmin();
    await waitFor(() => expect(screen.getByTestId('input-setup-media').props.value).toBe('/media'));
    await fireEvent.changeText(screen.getByTestId('input-setup-media'), '/media/library');
    await fireEvent.press(screen.getByTestId('btn-setup-check'));
    await waitFor(() => expect(disabled('btn-setup-continue')).toBeFalsy());
    await fireEvent.press(screen.getByTestId('btn-setup-continue'));
    await screen.findByTestId('screen-setup-3');
    await fireEvent.changeText(screen.getByTestId('input-qbt-host'), 'qbt.lan');
    await fireEvent.changeText(screen.getByTestId('input-qbt-port'), '9091');
    await fireEvent.changeText(screen.getByTestId('input-qbt-password'), 'secret');
    await fireEvent.press(screen.getByTestId('toggle-suwayomi'));
    await fireEvent.changeText(screen.getByTestId('input-suwayomi-url'), 'http://suwa:4567');

    await blip();

    expect(await screen.findByTestId('screen-setup-3')).toBeTruthy();
    expect(screen.getByTestId('input-qbt-host').props.value).toBe('qbt.lan');
    expect(screen.getByTestId('input-qbt-port').props.value).toBe('9091');
    expect(screen.getByTestId('input-qbt-password').props.value).toBe('secret');
    expect(screen.getByTestId('input-suwayomi-url').props.value).toBe('http://suwa:4567');
    // The earlier steps kept theirs too.
    await fireEvent.press(screen.getByTestId('onb-back'));
    await screen.findByTestId('screen-setup-2');
    expect(screen.getByTestId('input-setup-media').props.value).toBe('/media/library');
    expect(disabled('btn-setup-continue')).toBeFalsy();
    await fireEvent.press(screen.getByTestId('onb-back'));
    expect(await screen.findByTestId('setup-account-done')).toBeTruthy();
  });

  it('keeps what was typed on the account step', async () => {
    await renderWith(<Setup />);
    await fireEvent.changeText(screen.getByTestId('input-setup-email'), 'owner@example.com');
    await blip();
    expect((await screen.findByTestId('input-setup-email')).props.value).toBe('owner@example.com');
  });

  it('is forgotten once setup is launched', async () => {
    await renderWith(<Setup />);
    await createAdmin();
    await waitFor(() => expect(disabled('btn-setup-continue')).toBeFalsy());
    await fireEvent.press(screen.getByTestId('btn-setup-continue'));
    await screen.findByTestId('screen-setup-3');
    await fireEvent.press(screen.getByTestId('btn-qbt-test'));
    await screen.findByTestId('btn-qbt-test-ok');
    await fireEvent.press(screen.getByTestId('btn-setup-continue'));
    await screen.findByTestId('screen-setup-4');
    expect(peekSetupDraft('https://srv-new')).not.toBeNull();
    await fireEvent.press(screen.getByTestId('btn-setup-launch'));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('Connected'));
    await waitFor(() => expect(peekSetupDraft('https://srv-new')).toBeNull());
  });

  it('is forgotten when the user leaves the wizard', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await renderWith(<Setup />);
    await createAdmin();
    expect(peekSetupDraft('https://srv-new')).not.toBeNull();
    expect(await fireBeforeRemove()).toBe(true); // back to the account step
    expect(await fireBeforeRemove()).toBe(true); // asks
    await act(async () => alert.mock.calls[0]![2]![1]!.onPress?.());
    expect(peekSetupDraft('https://srv-new')).toBeNull();
    alert.mockRestore();
  });
});
