import { View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Download, HardDrive, Rocket, UserRound, type LucideIcon } from 'lucide-react-native';
import { useDeviceNoun } from '@/components/kit';
import { useOnboarding } from '@/state/onboardingStore';
import type { OnboardingStackParamList } from '@/navigation/types';
import { OfflineGate } from './Offline';
import { Actions, AsideCopy, OnbButton as Button, useOnb } from './tabletUi';
import { Fine, H1, hostOf, IconTile, InfoCard, Lead, Mono, OnbScreen } from './ui';

const STEPS: [LucideIcon, string, string][] = [
  [UserRound, 'Create the admin account', 'You can invite others later.'],
  [HardDrive, 'Check where files go', 'Make sure the library folder is writable.'],
  [Download, 'Connect a download client', 'qBittorrent or rTorrent, Suwayomi, or both.'],
];

/** "This server isn't set up yet" (mock `NotSetUp`): no admin account exists. */
function NotSetUpBody() {
  const navigation = useNavigation<NativeStackNavigationProp<OnboardingStackParamList>>();
  const { serverUrl } = useOnboarding();
  const { tablet, android } = useOnb();
  const device = useDeviceNoun();
  return (
    <OnbScreen
      testID="screen-not-set-up"
      onBack={() => navigation.goBack()}
      aside={
        <AsideCopy>
          {`Setup on ${device} is the same as the web wizard. Everything can be changed later in Settings.`}
        </AsideCopy>
      }
      footer={
        <Actions gap={4}>
          <Button
            testID="btn-setup-here"
            label={`Set it up on ${device}`}
            icon={Rocket}
            size="lg"
            onPress={() => navigation.navigate('Setup')}
          />
          <Button
            testID="btn-different-server"
            label="Use a different server"
            variant={tablet && android ? 'link' : 'ghost'}
            onPress={() => navigation.goBack()}
          />
        </Actions>
      }
    >
      <View style={{ paddingTop: 24 }}>
        <IconTile icon={Rocket} size={56} tone="elevated" />
        <H1
          sub={
            <Lead>
              bookkeeprr is running at <Mono>{hostOf(serverUrl)}</Mono> but has no admin yet. You
              can finish setup here or in a browser. It takes about three minutes.
            </Lead>
          }
        >
          This server isn&apos;t set up yet
        </H1>
        <View style={{ gap: 10 }}>
          {STEPS.map(([icon, title, desc]) => (
            <InfoCard key={title} icon={icon} title={title} desc={desc} />
          ))}
        </View>
        <View style={{ marginTop: 20 }}>
          <Fine>Already have an account on this server?</Fine>
          <Button
            testID="btn-not-set-up-sign-in"
            label="Sign in instead"
            variant="link"
            style={{ alignSelf: 'flex-start', paddingHorizontal: 0 }}
            onPress={() => navigation.navigate('SignIn')}
          />
        </View>
      </View>
    </OnbScreen>
  );
}

export default function NotSetUp() {
  const navigation = useNavigation();
  return (
    <OfflineGate onBack={() => navigation.goBack()}>
      <NotSetUpBody />
    </OfflineGate>
  );
}
