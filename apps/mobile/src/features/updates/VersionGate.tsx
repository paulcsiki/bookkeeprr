import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Linking, Platform, View, Text } from 'react-native';
import { AlertTriangle } from 'lucide-react-native';
import { AppConfig } from '@/lib/appConfig';
import { fetchVersion } from '@/api/anon-client';
import { useAuth } from '@/auth/AuthContext';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { withAlpha } from '@/theme/color';
import { Button } from '@/components/Button';
import { storeUrlFor } from '@/api/hooks/useUpdateAvailable';
import type { VersionResponse } from '@/api/schemas/version';

function compare(a: string, b: string): number {
  const pa = a.split('.').map((x) => parseInt(x, 10));
  const pb = b.split('.').map((x) => parseInt(x, 10));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** Where this platform's app updates come from, for the copy. */
const STORE_NAME = Platform.OS === 'ios' ? 'the App Store' : 'Google Play';

function blockFor(serverUrl: string, v: VersionResponse) {
  return { serverUrl, minSupported: v.min_supported, storeUrl: storeUrlFor(v) };
}

export function VersionGate({ children }: { children: ReactNode }) {
  const { state, signOut } = useAuth();
  const t = useTokens();
  // The block belongs to the server that set it: signing out ("Switch server")
  // or moving to another server lifts it, so onboarding can render.
  const [block, setBlock] = useState<{
    serverUrl: string;
    minSupported: string;
    storeUrl: string;
  } | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<'compatible' | 'still_blocked' | null>(null);
  const mine = AppConfig.version;
  const serverUrl = state.status === 'authenticated' ? state.creds.serverUrl : null;
  const blocked = block !== null && serverUrl !== null && block.serverUrl === serverUrl;

  useEffect(() => {
    setCheckResult(null);
    if (serverUrl === null) {
      setBlock(null);
      return;
    }
    let live = true;
    fetchVersion(serverUrl)
      .then((v) => {
        if (!live) return;
        setBlock(compare(mine, v.min_supported) < 0 ? blockFor(serverUrl, v) : null);
      })
      .catch(() => {
        /* network failure does not block — user can still try */
      });
    return () => {
      live = false;
    };
  }, [serverUrl, mine]);

  async function onCheckAgain() {
    if (serverUrl === null) return;
    setChecking(true);
    setCheckResult(null);
    try {
      const v = await fetchVersion(serverUrl);
      if (compare(mine, v.min_supported) >= 0) {
        setBlock(null);
        setCheckResult('compatible');
      } else {
        setBlock(blockFor(serverUrl, v));
        setCheckResult('still_blocked');
      }
    } catch {
      setCheckResult('still_blocked');
    } finally {
      setChecking(false);
    }
  }

  if (blocked) {
    return (
      <View
        style={{
          flex: 1,
          padding: 24,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: t.bg,
          gap: 14,
        }}
      >
        <View
          style={{
            width: 60,
            height: 60,
            borderRadius: 30,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: withAlpha(t.warn, 0.16),
            borderWidth: 1,
            borderColor: withAlpha(t.warn, 0.35),
          }}
        >
          <AlertTriangle size={26} color={t.warn} strokeWidth={2} />
        </View>
        <Text
          style={{
            fontFamily: fonts.mono.regular,
            fontSize: 10,
            letterSpacing: 1.5,
            textTransform: 'uppercase',
            color: t.textMuted,
          }}
        >
          App too old
        </Text>
        <Text style={[text.displayMd, { color: t.text }]}>Update required</Text>
        <Text
          style={[
            text.bodySm,
            { color: t.textMuted, textAlign: 'center', maxWidth: 320, lineHeight: 19 },
          ]}
        >
          {`This server requires a newer version of the bookkeeprr app. Update the app from ${STORE_NAME}, then check again.`}
        </Text>

        <View
          style={{
            width: '100%',
            maxWidth: 360,
            marginTop: 8,
            borderWidth: 1,
            borderColor: t.border,
            borderRadius: 12,
            backgroundColor: t.surface,
          }}
        >
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              paddingHorizontal: 14,
              paddingVertical: 10,
              borderBottomWidth: 1,
              borderBottomColor: t.border,
            }}
          >
            <Text style={{ fontFamily: fonts.sans.regular, fontSize: 12, color: t.textMuted }}>
              This app
            </Text>
            <Text style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: t.text }}>
              {mine}
            </Text>
          </View>
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              paddingHorizontal: 14,
              paddingVertical: 10,
            }}
          >
            <Text style={{ fontFamily: fonts.sans.regular, fontSize: 12, color: t.textMuted }}>
              Server requires ≥
            </Text>
            <Text
              testID="version-gate-min-supported"
              style={{ fontFamily: fonts.mono.regular, fontSize: 12, color: t.warn }}
            >
              {block?.minSupported ?? ''}
            </Text>
          </View>
        </View>

        {checkResult === 'still_blocked' ? (
          <Text style={[text.bodySm, { color: t.errFg, textAlign: 'center' }]}>
            Server still requires a newer app version.
          </Text>
        ) : null}

        <View style={{ width: '100%', maxWidth: 360, gap: 10, marginTop: 4 }}>
          <Button
            testID="btn-version-open-store"
            label={`Open ${STORE_NAME}`}
            onPress={() => {
              if (block) Linking.openURL(block.storeUrl).catch(() => undefined);
            }}
          />
          <Button
            testID="btn-version-check-again"
            label={checking ? 'Checking…' : 'Check again'}
            variant="secondary"
            onPress={() => void onCheckAgain()}
            disabled={checking}
          />
          {checking ? (
            <ActivityIndicator size="small" color={t.primary} style={{ alignSelf: 'center' }} />
          ) : null}
          <Button
            testID="btn-version-switch-server"
            label="Switch server"
            variant="ghost"
            onPress={() => void signOut()}
          />
        </View>
      </View>
    );
  }
  return <>{children}</>;
}
