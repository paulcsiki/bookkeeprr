'use client';

import { ShieldCheck } from 'lucide-react';
import {
  CardBody,
  Conn,
  Row,
  SettingsCard,
  TestButton,
  TextIn,
  useConnCheck,
} from '@/components/settings/ui';
import { sendJson } from '../metadata/api';

/** Blank URL means NovelUpdates is fetched directly. */
export function saveFlaresolverr(url: string): Promise<void> {
  return sendJson('/api/settings/flaresolverr', 'PUT', { url });
}

/** Sends the typed URL so it can be tested before saving; blank tests the stored one. */
export function testFlaresolverr(url: string): Promise<void> {
  return sendJson('/api/settings/flaresolverr/test', 'POST', url.trim().length > 0 ? { url } : {});
}

export function FlaresolverrCard({
  savedUrl,
  value,
  onChange,
}: {
  /** The stored URL: drives the connection status. */
  savedUrl: string;
  value: string;
  onChange: (v: string) => void;
}): React.JSX.Element {
  // The test makes FlareSolverr solve a Cloudflare challenge (slow), so it
  // runs on demand rather than on every page open.
  const conn = useConnCheck(savedUrl.trim().length > 0, () => testFlaresolverr(''), {
    auto: false,
  });
  return (
    <SettingsCard
      id="flaresolverr"
      icon={ShieldCheck}
      title="FlareSolverr"
      desc="A self-hosted proxy that solves Cloudflare's JS challenge. When set, NovelUpdates requests go through it; leave blank to fetch directly."
      right={<Conn state={conn.state} word={conn.word} detail={conn.detail} />}
    >
      <Row
        label="URL"
        htmlFor="flaresolverr-url"
        help={
          <>
            NovelUpdates sits behind Cloudflare, which returns{' '}
            <span className="font-mono">403</span> for plain server-side fetches. Run FlareSolverr
            (the proxy Sonarr, Radarr and Prowlarr use) and point bookkeeprr at it, typically{' '}
            <span className="font-mono">http://flaresolverr:8191</span>.
          </>
        }
      >
        <TextIn
          id="flaresolverr-url"
          type="url"
          mono
          value={value}
          onChange={onChange}
          placeholder="http://flaresolverr:8191"
        />
      </Row>
      <CardBody>
        <TestButton
          label="Test"
          okText="FlareSolverr reached NovelUpdates"
          onTest={() => testFlaresolverr(value)}
          onState={conn.onState}
        />
      </CardBody>
    </SettingsCard>
  );
}
