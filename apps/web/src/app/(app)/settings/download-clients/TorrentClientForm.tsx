'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { AlertTriangle, Download, FolderTree, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  CardBody,
  Conn,
  Row,
  SaveBar,
  Secret,
  Seg,
  SettingsCard,
  TestButton,
  TextIn,
  ToggleEnd,
  useConnCheck,
  useDraft,
} from '@/components/settings/ui';
import { apiFetch } from '@/lib/api-fetch';
import { errorMessage } from '@/lib/api-error';
import { TORRENT_CLIENT_LABEL, type TorrentClientName } from '@/lib/torrent-client-label';

export type PathMapping = { remote: string; local: string };

/** GET /api/settings/torrent-client, passwords masked ("****" or ""). */
export type TorrentClientConfig = {
  kind: TorrentClientName | null;
  qbittorrent: {
    host: string;
    port: number;
    username: string;
    password: string;
    useHttps: boolean;
  };
  rtorrent: { url: string; username: string; password: string };
  downloadDir: string;
  pathMappings: PathMapping[];
};

type Kind = TorrentClientName | 'none';

type Draft = {
  kind: Kind;
  qHost: string;
  qPort: string;
  qUser: string;
  /** A new password; '' keeps the stored one (while the endpoint is unchanged). */
  qPass: string;
  qHttps: boolean;
  rUrl: string;
  rUser: string;
  rPass: string;
  dir: string;
  maps: PathMapping[];
};

type Conflict = { reason: 'active' | 'leftovers'; count: number; message: string };

const MASK = '****';

function seed(c: TorrentClientConfig): Draft {
  return {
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
  };
}

const portOf = (s: string): number | null => {
  const t = s.trim();
  const n = Number(t);
  return /^\d+$/.test(t) && n >= 1 && n <= 65535 ? n : null;
};
const isHttpUrl = (s: string): boolean => /^https?:\/\/[^\s@/]+(\/\S*)?$/i.test(s.trim());
const isAbsolute = (s: string): boolean => s.trim().startsWith('/');

function problem(d: Draft): string | null {
  if (d.kind === 'qbittorrent') {
    if (d.qHost.trim() === '') return 'Enter the qBittorrent host';
    if (d.qHost.includes('@')) return 'Enter the host only, without a user name';
    if (portOf(d.qPort) === null) return 'Enter a port from 1 to 65535';
  }
  if (d.kind === 'rtorrent' && !isHttpUrl(d.rUrl)) return 'Enter the rTorrent XML-RPC URL';
  if (d.dir.trim() !== '' && !isAbsolute(d.dir)) return 'The download folder must be absolute';
  return null;
}

function body(d: Draft, saved: TorrentClientConfig): Record<string, unknown> {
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

/** POST /api/torrent-client/test; resolves to the detail shown on success. */
async function testConnection(payload: Record<string, unknown>): Promise<string> {
  const r = await apiFetch('/api/torrent-client/test', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const b = (await r.json().catch(() => ({}))) as {
    ok?: boolean;
    version?: string;
    error?: string;
  };
  if (!r.ok || b.ok === false) throw new Error(b.error ?? `HTTP ${r.status}`);
  return b.version ? `Connected · ${b.version}` : 'Connected';
}

const name = (k: Kind): string => (k === 'none' ? 'no client' : TORRENT_CLIENT_LABEL[k]);

export function TorrentClientForm({
  initial,
  canEdit,
}: {
  initial: TorrentClientConfig;
  /** Tests and saves are admin-only; members see the settings read-only. */
  canEdit: boolean;
}): React.JSX.Element {
  const [saved, setSaved] = useState(initial);
  const d = useDraft<Draft>(seed(initial));
  const v = d.v;
  const [saving, setSaving] = useState(false);
  const [blocked, setBlocked] = useState<Conflict | null>(null);
  const [confirm, setConfirm] = useState<Conflict | null>(null);
  const [deleteData, setDeleteData] = useState(false);
  const [newMap, setNewMap] = useState<PathMapping>({ remote: '', local: '' });
  const [probe, setProbe] = useState('');
  const [probeResult, setProbeResult] = useState<{ mapped: string; exists: boolean } | null>(null);

  const savedKind: Kind = saved.kind ?? 'none';
  // Admins: check the saved connection on load (a blank password makes the
  // server use the stored one). Members cannot run the test.
  const conn = useConnCheck(
    savedKind !== 'none',
    () =>
      testConnection(
        saved.kind === 'rtorrent'
          ? {
              kind: 'rtorrent',
              url: saved.rtorrent.url,
              username: saved.rtorrent.username,
              password: '',
            }
          : {
              kind: 'qbittorrent',
              host: saved.qbittorrent.host,
              port: saved.qbittorrent.port,
              username: saved.qbittorrent.username,
              password: '',
              useHttps: saved.qbittorrent.useHttps,
            },
      ),
    { auto: canEdit },
  );
  const patch = (p: Partial<Draft>): void => {
    d.patch(p);
    setBlocked(null);
  };

  const qStored =
    saved.qbittorrent.password === MASK &&
    v.qHost.trim() === saved.qbittorrent.host &&
    portOf(v.qPort) === saved.qbittorrent.port &&
    v.qHttps === saved.qbittorrent.useHttps;
  const rStored = saved.rtorrent.password === MASK && v.rUrl.trim() === saved.rtorrent.url;

  async function runSave(flags?: { deleteOldData: boolean }): Promise<void> {
    setSaving(true);
    try {
      const r = await apiFetch('/api/settings/torrent-client', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...body(v, saved),
          ...(flags ? { confirmClearOld: true, deleteOldData: flags.deleteOldData } : {}),
        }),
      });
      if (r.status === 409) {
        const c = (await r.json()) as Conflict;
        if (c.reason === 'active') setBlocked(c);
        else {
          setDeleteData(false);
          setConfirm(c);
        }
        return;
      }
      if (!r.ok) {
        toast.error(await errorMessage(r, 'Save failed'));
        return;
      }
      const res = (await r.json()) as { cleared: number; clearErrors: string[] };
      const next: TorrentClientConfig = {
        kind: v.kind === 'none' ? null : v.kind,
        qbittorrent: {
          host: v.qHost.trim(),
          port: portOf(v.qPort) ?? saved.qbittorrent.port,
          username: v.qUser,
          password: v.qPass !== '' || qStored ? MASK : '',
          useHttps: v.qHttps,
        },
        rtorrent: {
          url: v.rUrl.trim(),
          username: v.rUser,
          password: v.rPass !== '' || rStored ? MASK : '',
        },
        downloadDir: v.dir.trim(),
        pathMappings: v.maps,
      };
      setSaved(next);
      d.commit(seed(next));
      setConfirm(null);
      setBlocked(null);
      conn.onState('idle');
      toast.success(
        res.clearErrors.length > 0
          ? `Saved. ${res.clearErrors.length} torrents could not be removed from ${name(savedKind)}`
          : res.cleared > 0
            ? `Saved. Removed ${res.cleared} torrents from ${name(savedKind)}`
            : 'Saved torrent client',
      );
    } finally {
      setSaving(false);
    }
  }

  async function testClient(): Promise<string> {
    if (v.kind === 'none') throw new Error('Pick a torrent client first');
    return testConnection(
      v.kind === 'qbittorrent'
        ? {
            kind: 'qbittorrent',
            host: v.qHost.trim(),
            port: portOf(v.qPort) ?? 8080,
            username: v.qUser,
            password: v.qPass,
            useHttps: v.qHttps,
          }
        : { kind: 'rtorrent', url: v.rUrl.trim(), username: v.rUser, password: v.rPass },
    );
  }

  async function testPath(): Promise<void> {
    setProbeResult(null);
    const r = await apiFetch('/api/torrent-client/test-path', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: probe.trim(), pathMappings: v.maps }),
    });
    if (!r.ok) {
      toast.error(await errorMessage(r, "Couldn't check that path"));
      return;
    }
    setProbeResult((await r.json()) as { mapped: string; exists: boolean });
  }

  const err = problem(v);
  const canAdd = isAbsolute(newMap.remote) && isAbsolute(newMap.local);

  return (
    <>
      <SettingsCard
        title="Torrent client"
        desc="The one torrent client bookkeeprr sends grabs to, and how it logs in."
        icon={Download}
        right={<Conn state={conn.state} word={conn.word} detail={conn.detail} />}
      >
        <Row label="Client" help="Switching moves new grabs to the other client.">
          <div className="flex md:justify-end">
            <Seg<Kind>
              label="Torrent client"
              value={v.kind}
              onChange={(kind) => patch({ kind })}
              options={[
                { v: 'none', l: 'None' },
                { v: 'qbittorrent', l: TORRENT_CLIENT_LABEL.qbittorrent },
                { v: 'rtorrent', l: TORRENT_CLIENT_LABEL.rtorrent },
              ]}
            />
          </div>
        </Row>
        {v.kind === 'qbittorrent' && (
          <>
            <Row label="Host" help="Without http:// or a port." htmlFor="tc-host">
              <TextIn
                id="tc-host"
                mono
                value={v.qHost}
                onChange={(qHost) => patch({ qHost })}
                placeholder="qbt.local"
              />
            </Row>
            <Row label="Port" htmlFor="tc-port">
              <TextIn
                id="tc-port"
                mono
                value={v.qPort}
                onChange={(qPort) => patch({ qPort })}
                invalid={portOf(v.qPort) === null}
              />
            </Row>
            <Row label="Use HTTPS">
              <ToggleEnd label="Use HTTPS" on={v.qHttps} onChange={(qHttps) => patch({ qHttps })} />
            </Row>
            <Row label="Username" htmlFor="tc-user">
              <TextIn
                id="tc-user"
                value={v.qUser}
                onChange={(qUser) => patch({ qUser })}
                autoComplete="off"
              />
            </Row>
            <Row label="Password">
              <Secret
                id="tc-pass"
                label="Password"
                stored={qStored}
                value={v.qPass}
                onChange={(qPass) => patch({ qPass })}
              />
            </Row>
          </>
        )}
        {v.kind === 'rtorrent' && (
          <>
            <Row label="XML-RPC URL" help="For example http://rtorrent:8000/RPC2." htmlFor="tc-url">
              <TextIn
                id="tc-url"
                mono
                value={v.rUrl}
                onChange={(rUrl) => patch({ rUrl })}
                placeholder="http://rtorrent:8000/RPC2"
              />
            </Row>
            <Row
              label="Username"
              help="Only for an XML-RPC endpoint behind basic auth."
              htmlFor="tc-ruser"
            >
              <TextIn
                id="tc-ruser"
                value={v.rUser}
                onChange={(rUser) => patch({ rUser })}
                autoComplete="off"
              />
            </Row>
            <Row label="Password">
              <Secret
                id="tc-rpass"
                label="Password"
                stored={rStored}
                value={v.rPass}
                onChange={(rPass) => patch({ rPass })}
              />
            </Row>
          </>
        )}
        <Row
          label="Download folder"
          help="Where the torrent client saves new downloads, as the client sees it. Empty uses the client's own default."
          htmlFor="tc-dir"
        >
          <TextIn
            id="tc-dir"
            mono
            value={v.dir}
            onChange={(dir) => patch({ dir })}
            placeholder="/downloads"
          />
        </Row>
        {canEdit && v.kind !== 'none' && (
          <CardBody>
            <TestButton onState={conn.onState} onTest={testClient} />
          </CardBody>
        )}
        {blocked && (
          <div
            role="alert"
            className="flex items-start gap-2 px-5 py-3 text-[13.5px] text-foreground"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
            <span>{blocked.message}</span>
          </div>
        )}
        {confirm && (
          <div role="alertdialog" aria-label="Confirm switch" className="space-y-3 px-5 py-4">
            <p className="text-[13.5px] text-foreground">
              {confirm.message}. bookkeeprr removes them from {name(savedKind)} when it switches.
            </p>
            <label className="flex items-center gap-2 text-[13.5px] text-muted-foreground">
              <input
                type="checkbox"
                checked={deleteData}
                onChange={(e) => setDeleteData(e.target.checked)}
                className="size-4 accent-[var(--color-primary)]"
              />
              Also delete their downloaded data
            </label>
            <div className="flex gap-2">
              <Button
                type="button"
                disabled={saving}
                onClick={() => void runSave({ deleteOldData: deleteData })}
              >
                Switch and remove {confirm.count}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setConfirm(null)}>
                Cancel
              </Button>
            </div>
          </div>
        )}
      </SettingsCard>

      <SettingsCard
        title="Path mappings"
        desc="Needed when the torrent client sees a folder under a different path than bookkeeprr (for example separate containers)."
        icon={FolderTree}
      >
        {v.maps.length > 0 && (
          <CardBody>
            <ul className="space-y-2" aria-label="Path mappings">
              {v.maps.map((m, i) => (
                <li key={`${m.remote}->${m.local}`} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-mono text-[13px]">
                    {m.remote} <span className="text-muted-foreground">→</span> {m.local}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove mapping ${m.remote}`}
                    onClick={() => patch({ maps: v.maps.filter((_, j) => j !== i) })}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          </CardBody>
        )}
        <Row
          label="Add a mapping"
          help="Client path, then the same folder as bookkeeprr sees it."
          stack
        >
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <TextIn
              label="Client path"
              mono
              value={newMap.remote}
              onChange={(remote) => setNewMap((x) => ({ ...x, remote }))}
              placeholder="/downloads"
            />
            <TextIn
              label="bookkeeprr path"
              mono
              value={newMap.local}
              onChange={(local) => setNewMap((x) => ({ ...x, local }))}
              placeholder="/media/downloads"
            />
            <Button
              type="button"
              variant="outline"
              disabled={!canAdd}
              onClick={() => {
                patch({
                  maps: [...v.maps, { remote: newMap.remote.trim(), local: newMap.local.trim() }],
                });
                setNewMap({ remote: '', local: '' });
              }}
            >
              <Plus className="size-4" aria-hidden /> Add
            </Button>
          </div>
        </Row>
        {canEdit && (
          <Row
            label="Test path"
            help="A path as the torrent client reports it: shows where bookkeeprr looks and whether it exists."
            stack
          >
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-[220px] flex-1">
                <TextIn
                  label="Path to test"
                  mono
                  value={probe}
                  onChange={setProbe}
                  placeholder="/downloads/Some Torrent"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={!isAbsolute(probe)}
                onClick={() => void testPath()}
              >
                Test path
              </Button>
            </div>
            {probeResult && (
              <p role="status" className="mt-2 text-[13px]">
                <span className="font-mono">{probeResult.mapped}</span>{' '}
                <span className={probeResult.exists ? 'text-ok' : 'text-err'}>
                  {probeResult.exists ? 'exists' : 'not found'}
                </span>
              </p>
            )}
          </Row>
        )}
      </SettingsCard>

      <SaveBar
        dirty={d.dirty}
        onDiscard={() => {
          d.reset();
          setBlocked(null);
          setConfirm(null);
        }}
        onSave={() => void runSave()}
        saving={saving}
        error={err}
      />
    </>
  );
}
