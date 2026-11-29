'use client';

import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  CardBody,
  Conn,
  Row,
  Secret,
  SettingsCard,
  StatusPill,
  TestButton,
  useConnCheck,
} from '@/components/settings/ui';

/**
 * Card for a metadata source that needs a key: the secret field, a connection
 * status and (when the source has a test endpoint) a test button. Third-party
 * APIs are never checked automatically, to save their quotas: the status reads
 * "Not checked" until a test runs, and Off while no key is stored.
 */
export function KeyedSourceCard({
  id,
  icon,
  title,
  desc,
  how,
  secretLabel,
  inputId,
  stored,
  value,
  onChange,
  test,
}: {
  id: string;
  icon: LucideIcon;
  title: string;
  desc: ReactNode;
  how: ReactNode;
  secretLabel: string;
  inputId: string;
  stored: boolean;
  value: string;
  onChange: (v: string) => void;
  /** Runs the source's test endpoint with the typed value ('' = the stored one). */
  test?: (typed: string) => Promise<void>;
}): React.JSX.Element {
  const conn = useConnCheck(stored, test ? () => test('') : undefined, { auto: false });
  const right = test ? (
    <Conn state={conn.state} word={conn.word} detail={conn.detail} />
  ) : stored ? (
    <StatusPill tone="ok">Key set</StatusPill>
  ) : (
    <StatusPill tone="muted">No key</StatusPill>
  );
  return (
    <SettingsCard id={id} icon={icon} title={title} desc={desc} right={right}>
      <Row label={secretLabel} help={how} htmlFor={inputId}>
        <Secret
          id={inputId}
          label={secretLabel}
          stored={stored}
          value={value}
          onChange={onChange}
          help={stored ? undefined : 'Not set.'}
        />
      </Row>
      {test && (
        <CardBody>
          <TestButton
            label="Test"
            okText={`${title} answered`}
            disabled={value.length === 0 && !stored}
            onTest={() => test(value)}
            onState={conn.onState}
          />
        </CardBody>
      )}
    </SettingsCard>
  );
}
