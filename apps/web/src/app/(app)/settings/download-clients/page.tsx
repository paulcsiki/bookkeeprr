import { redirect } from 'next/navigation';
import { getActor } from '@/server/auth/get-actor';
import { torrentClientSetting } from '@/server/db/settings/torrent-client';
import { suwayomiSetting } from '@/server/db/settings/suwayomi';
import { Cards, MemberReadOnly, PageHead } from '@/components/settings/ui';
import { SuwayomiForm } from '../suwayomi/SuwayomiForm';
import { TorrentClientForm } from './TorrentClientForm';

export const dynamic = 'force-dynamic';

const mask = (p: string): string => (p.length > 0 ? '****' : '');

/** The torrent client (qBittorrent or rTorrent) and Suwayomi on one page. */
export default async function DownloadClientsPage(): Promise<React.JSX.Element> {
  const actor = await getActor();
  if (actor === null) redirect('/login?next=/settings/download-clients');
  const isAdmin = actor.role === 'admin';
  const tc = await torrentClientSetting.get();
  const suwa = isAdmin ? await suwayomiSetting.get() : null;
  return (
    <>
      <PageHead
        title="Download clients"
        desc="Your torrent client downloads torrents. Suwayomi downloads manga and comic chapters from online sources."
      />
      <MemberReadOnly readOnly={!isAdmin}>
        <Cards>
          <div id="torrent-client" className="scroll-mt-6">
            <TorrentClientForm
              canEdit={isAdmin}
              initial={{
                kind: tc.kind,
                qbittorrent: { ...tc.qbittorrent, password: mask(tc.qbittorrent.password) },
                rtorrent: { ...tc.rtorrent, password: mask(tc.rtorrent.password) },
                downloadDir: tc.downloadDir,
                pathMappings: tc.pathMappings,
              }}
            />
          </div>
          {suwa && (
            <div id="suwayomi" className="scroll-mt-6">
              <SuwayomiForm
                initial={{ ...suwa, password: suwa.password.length > 0 ? '****' : '' }}
              />
            </div>
          )}
        </Cards>
      </MemberReadOnly>
    </>
  );
}
