import { useEffect, useState } from 'react';
import {
  CommonActions,
  useNavigation,
  type NavigationAction,
  type NavigationProp,
} from '@react-navigation/native';
import { toast, useDirty, type TestStatus } from '@/components/kit';
import { apiErrorMessage } from '@/api/error-message';
import {
  useSaveTorrentClient,
  useStorage,
  useTestTorrentClient,
  useTestTorrentPath,
  useTorrentClient,
} from '@/api/hooks';
import {
  TORRENT_CLIENT_NAME,
  TORRENT_SECRET_MASK,
  type PathMapping,
  type TorrentClientBody,
  type TorrentClientConfig,
  type TorrentClientKind,
  type TorrentPathResult,
  type TorrentSwitchConflict,
} from '@/api/schemas';
import { useIsOnline, useOnlineGate } from '@/features/system/online';
import type { AppTabsParamList } from '@/navigation/types';

export type Kind = TorrentClientKind | 'none';

export interface Draft {
  kind: Kind;
  qHost: string;
  qPort: string;
  qUser: string;
  qPass: string; // a NEW password; '' keeps the stored one
  qHttps: boolean;
  rUrl: string;
  rUser: string;
  rPass: string; // a NEW password; '' keeps the stored one
  dir: string;
  maps: PathMapping[];
}

export const EMPTY: Draft = {
  kind: 'none',
  qHost: '',
  qPort: '8080',
  qUser: '',
  qPass: '',
  qHttps: false,
  rUrl: '',
  rUser: '',
  rPass: '',
  dir: '',
  maps: [],
};

export const seed = (c: TorrentClientConfig): Draft => ({
  kind: c.kind ?? 'none',
  qHost: c.qbittorrent.host,
  qPort: String(c.qbittorrent.port),
  qUser: c.qbittorrent.username,
  qPass: '',
  qHttps: c.qbittorrent.useHttps,
  rUrl: c.rtorrent.url,
  rUser: c.rtorrent.username,
  rPass: '',
  dir: c.downloadDir,
  maps: c.pathMappings,
});

export const portOf = (s: string): number | null => {
  const n = Number(s.trim());
  return /^\d+$/.test(s.trim()) && n >= 1 && n <= 65535 ? n : null;
};
export const isHttpUrl = (s: string) => /^https?:\/\/[^\s@/]+(\/\S*)?$/i.test(s.trim());
export const isAbsolute = (s: string) => s.trim().startsWith('/');

/** The first thing wrong with the draft, as the message the save bar shows. */
export function problem(d: Draft): string | null {
  if (d.kind === 'qbittorrent') {
    if (d.qHost.trim() === '') return 'Enter the qBittorrent host';
    if (d.qHost.includes('@')) return 'Enter the host only, without a user name';
    if (portOf(d.qPort) === null) return 'Enter a port from 1 to 65535';
  }
  if (d.kind === 'rtorrent' && !isHttpUrl(d.rUrl)) return 'Enter the rTorrent XML-RPC URL';
  return null;
}

export function buildBody(d: Draft, saved: TorrentClientConfig): TorrentClientBody {
  return {
    kind: d.kind === 'none' ? null : d.kind,
    qbittorrent: {
      host: d.qHost.trim(),
      port: portOf(d.qPort) ?? saved.qbittorrent.port,
      username: d.qUser,
      password: d.qPass,
      useHttps: d.qHttps,
    },
    rtorrent: { url: d.rUrl.trim(), username: d.rUser, password: d.rPass },
    downloadDir: d.dir.trim(),
    pathMappings: d.maps,
  };
}

/**
 * The torrent client settings form: draft, validation, the connection and
 * path tests, path mapping edits and the two refused-switch flows. The page
 * renders `TorrentClientCards` and calls `save` from its own save bar.
 */
export function useTorrentClientForm() {
  const navigation = useNavigation();
  const online = useIsOnline();
  const { gate } = useOnlineGate();
  const q = useTorrentClient();
  const storage = useStorage();
  const save = useSaveTorrentClient();
  const testClient = useTestTorrentClient();
  const testPath = useTestTorrentPath();

  const saved = q.data ?? null;
  const form = useDirty<Draft>(saved ? seed(saved) : EMPTY);
  const { dirty, rebase } = form;
  const seedKey = saved ? JSON.stringify(seed(saved)) : '';
  useEffect(() => {
    if (saved && !dirty) rebase(seed(saved));
    // Re-seed from the server only while the form is clean.
  }, [seedKey]);
  const d = form.v;

  const [test, setTest] = useState<{ status: TestStatus; message?: string }>({ status: 'idle' });
  const [blocked, setBlocked] = useState<TorrentSwitchConflict | null>(null);
  const [confirm, setConfirm] = useState<TorrentSwitchConflict | null>(null);
  const [deleteData, setDeleteData] = useState(false);
  const [mapEdit, setMapEdit] = useState<{
    index: number | null;
    remote: string;
    local: string;
  } | null>(null);
  const [probe, setProbe] = useState('');
  const [probeResult, setProbeResult] = useState<TorrentPathResult | null>(null);

  // Any edit makes an earlier test result or blocked-switch message stale.
  const set = (patch: Partial<Draft>) => {
    form.set(patch);
    setTest({ status: 'idle' });
    setBlocked(null);
  };

  const err = !online ? 'Reconnect to save' : problem(d);
  const savedKind: Kind = saved?.kind ?? 'none';
  const name = (k: Kind) => (k === 'none' ? 'no client' : TORRENT_CLIENT_NAME[k]);

  const qbtEndpointChanged =
    saved !== null &&
    (d.qHost.trim() !== saved.qbittorrent.host ||
      portOf(d.qPort) !== saved.qbittorrent.port ||
      d.qHttps !== saved.qbittorrent.useHttps);
  const rtEndpointChanged = saved !== null && d.rUrl.trim() !== saved.rtorrent.url;
  const qStored = saved?.qbittorrent.password === TORRENT_SECRET_MASK;
  const rStored = saved?.rtorrent.password === TORRENT_SECRET_MASK;

  // Saves the client settings. `saved: false` means nothing changed on the
  // server (a refused switch waits for its confirmation, or the save failed);
  // `notice` is the extra line to show when something was cleared.
  const runSave = async (confirmFlags?: {
    deleteOldData: boolean;
  }): Promise<{ saved: boolean; notice?: string | undefined; tone?: 'ok' | 'info' }> => {
    if (!saved) return { saved: true };
    try {
      const r = await save.mutateAsync({
        ...buildBody(d, saved),
        ...(confirmFlags
          ? { confirmClearOld: true, deleteOldData: confirmFlags.deleteOldData }
          : {}),
      });
      if (r.kind === 'conflict') {
        if (r.conflict.reason === 'active') {
          setBlocked(r.conflict);
        } else {
          // Leftovers: ask first, default the data choice to the cleanup policy.
          setDeleteData(storage.data?.torrentCleanup.deleteFiles ?? false);
          setConfirm(r.conflict);
        }
        return { saved: false };
      }
      setConfirm(null);
      setBlocked(null);
      form.commit();
      setTest({ status: 'idle' });
      return {
        saved: true,
        notice:
          r.clearErrors.length > 0
            ? `${r.clearErrors.length} torrents could not be removed from ${name(savedKind)}`
            : r.cleared > 0
              ? `Removed ${r.cleared} torrents from ${name(savedKind)}`
              : undefined,
        tone: r.clearErrors.length > 0 ? 'info' : 'ok',
      };
    } catch (e) {
      setConfirm(null);
      toast({ message: apiErrorMessage(e, "Couldn't save the download client."), tone: 'err' });
      return { saved: false };
    }
  };
  // The leftovers confirmation repeats the save with the flags and reports itself.
  const onConfirmSwitch = gate(async () => {
    const r = await runSave({ deleteOldData: deleteData });
    if (r.saved) toast({ message: 'Download client saved', sub: r.notice, tone: r.tone ?? 'ok' });
  });

  const onTest = gate(async () => {
    if (d.kind === 'none') return;
    setTest({ status: 'busy' });
    try {
      const r = await testClient.mutateAsync(
        d.kind === 'qbittorrent'
          ? {
              kind: 'qbittorrent',
              host: d.qHost.trim(),
              port: portOf(d.qPort) ?? 8080,
              username: d.qUser,
              password: d.qPass,
              useHttps: d.qHttps,
            }
          : { kind: 'rtorrent', url: d.rUrl.trim(), username: d.rUser, password: d.rPass },
      );
      setTest(
        r.ok
          ? { status: 'ok', message: r.version ? `Connected · ${r.version}` : 'Connected' }
          : { status: 'fail', message: r.error ?? 'Connection test failed.' },
      );
    } catch (e) {
      setTest({ status: 'fail', message: apiErrorMessage(e, 'Connection test failed.') });
    }
  });

  const onProbe = gate(async () => {
    setProbeResult(null);
    try {
      setProbeResult(await testPath.mutateAsync({ path: probe.trim(), pathMappings: d.maps }));
    } catch (e) {
      toast({ message: apiErrorMessage(e, "Couldn't check that path."), tone: 'err' });
    }
  });

  const openActivity = () => {
    const tabNav = navigation.getParent<NavigationProp<AppTabsParamList>>();
    tabNav?.dispatch(
      CommonActions.navigate('Home', { screen: 'Activity', initial: false }) as NavigationAction,
    );
  };

  const saveMapping = () => {
    if (!mapEdit) return;
    const row = { remote: mapEdit.remote.trim(), local: mapEdit.local.trim() };
    const maps =
      mapEdit.index === null
        ? [...d.maps, row]
        : d.maps.map((m, i) => (i === mapEdit.index ? row : m));
    set({ maps });
    setProbeResult(null);
    setMapEdit(null);
  };
  const removeMapping = () => {
    if (!mapEdit || mapEdit.index === null) return;
    set({ maps: d.maps.filter((_, i) => i !== mapEdit.index) });
    setProbeResult(null);
    setMapEdit(null);
  };
  const mapBad =
    mapEdit !== null &&
    (mapEdit.remote.trim() === '' ||
      mapEdit.local.trim() === '' ||
      !isAbsolute(mapEdit.remote) ||
      !isAbsolute(mapEdit.local));

  const active = d.kind !== 'none';

  const discard = () => {
    form.discard();
    setBlocked(null);
    setTest({ status: 'idle' });
  };

  return {
    online,
    query: q,
    loaded: saved !== null,
    dirty,
    error: err,
    saving: save.isPending,
    save: runSave,
    discard,
    d,
    set,
    saved,
    savedKind,
    name,
    qStored,
    rStored,
    qbtEndpointChanged,
    rtEndpointChanged,
    test,
    onTest,
    blocked,
    openActivity,
    probe,
    setProbe,
    probeResult,
    clearProbeResult: () => setProbeResult(null),
    onProbe,
    probing: testPath.isPending,
    mapEdit,
    setMapEdit,
    saveMapping,
    removeMapping,
    mapBad,
    confirm,
    setConfirm,
    deleteData,
    setDeleteData,
    onConfirmSwitch,
    active,
  };
}

export type TorrentClientForm = ReturnType<typeof useTorrentClientForm>;
