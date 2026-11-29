import { LockOpen } from 'lucide-react-native';
import { UNENCRYPTED_NOTE_TITLE } from '@bookkeeprr/logic';
import { Banner } from '@/components/kit';

/**
 * Shown for every plain-http server the app allows (home-network addresses
 * only, MP-12). Informational, no confirm step: public http is refused.
 */
export function UnencryptedNote({
  testID = 'unencrypted-note',
  httpsFailed = false,
}: {
  testID?: string;
  /** The address was typed without a scheme and https failed (MP3-2). */
  httpsFailed?: boolean;
}) {
  return (
    <Banner tone="warn" icon={LockOpen} title={UNENCRYPTED_NOTE_TITLE} testID={testID}>
      {httpsFailed ? "https didn't work at this address, so the app is using http. " : ''}
      This server uses http, so your password and sign-in token cross your home network unencrypted.
      Use https if you can.
    </Banner>
  );
}
