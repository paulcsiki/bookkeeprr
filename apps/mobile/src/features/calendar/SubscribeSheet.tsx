import { useEffect, useState } from 'react';
import { Clipboard, Linking, Pressable, Text, View } from 'react-native';
import { AlertTriangle, CalendarPlus, Copy } from 'lucide-react-native';
import {
  AdaptiveSheet,
  Button,
  Skeleton,
  toast,
  useDeviceName,
  useKitPlatform,
} from '@/components/kit';
import { useLayout } from '@/responsive/useLayout';
import { useCalendarFeed, useRotateCalendarFeed } from '@/api/hooks/useCalendarFeed';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { googleCalendarUrl, maskFeedUrl } from './calendarModel';

/**
 * Subscribe (iCal) sheet. iOS hands the webcal:// link to Calendar's
 * subscribe flow; Android opens Google Calendar's add-by-URL page. The feed
 * link (token masked) can be copied, or replaced so the old link stops working.
 */
export function SubscribeSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTokens();
  const android = useKitPlatform() === 'android';
  const tablet = useLayout().isTablet;
  const device = useDeviceName();
  const feed = useCalendarFeed(open);
  const rotate = useRotateCalendarFeed();
  const data = feed.data;
  // A new link breaks every existing subscription, so it asks first.
  const [confirmRenew, setConfirmRenew] = useState(false);
  useEffect(() => {
    if (!open) setConfirmRenew(false);
  }, [open]);

  const add = async () => {
    if (!data) return;
    const target = android ? googleCalendarUrl(data.webcalUrl) : data.webcalUrl;
    try {
      await Linking.openURL(target);
      onClose();
    } catch {
      toast({
        message: 'Could not open your calendar',
        sub: 'Copy the link and add it in your calendar app.',
        tone: 'err',
      });
    }
  };

  const copy = () => {
    if (!data) return;
    Clipboard.setString(data.url);
    toast({ message: 'Calendar link copied', tone: 'ok' });
  };

  const renew = () => {
    setConfirmRenew(false);
    rotate.mutate(undefined, {
      onSuccess: () =>
        toast({
          message: 'New calendar link',
          sub: 'The old link no longer works. Subscribe again with this one.',
          tone: 'ok',
        }),
      onError: () => toast({ message: 'Could not make a new link', tone: 'err' }),
    });
  };

  return (
    <AdaptiveSheet
      open={open}
      onClose={onClose}
      label="Subscribe"
      title="Subscribe"
      testID="cal-subscribe-sheet"
    >
      <View style={tablet ? undefined : { paddingHorizontal: 20 }}>
        <Text style={[text.body, { fontSize: 14, lineHeight: 21, color: t.textMuted }]}>
          {`Add these release dates to ${device}'s calendar. It updates on its own.`}
        </Text>
        {feed.isError ? (
          <View style={{ marginTop: 16, gap: 10 }}>
            <Text testID="cal-subscribe-error" style={[text.bodySm, { color: t.err }]}>
              {
                "Couldn't get your calendar link. The server may be too old for calendar subscriptions, or unreachable."
              }
            </Text>
            <Button label="Try again" variant="secondary" onPress={() => void feed.refetch()} />
          </View>
        ) : (
          <>
            <View style={{ marginTop: 16 }}>
              <Button
                testID="cal-subscribe-add"
                label={android ? 'Add to Google Calendar' : 'Add to Calendar'}
                icon={CalendarPlus}
                size="lg"
                disabled={!data}
                onPress={() => void add()}
              />
            </View>
            <View
              style={{
                marginTop: 12,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: t.border,
                backgroundColor: t.sunken,
                padding: 6,
                paddingLeft: 12,
              }}
            >
              {data ? (
                <Text
                  testID="cal-subscribe-url"
                  numberOfLines={1}
                  ellipsizeMode="middle"
                  style={{
                    flex: 1,
                    fontFamily: fonts.mono.regular,
                    fontSize: 12,
                    color: t.textMuted,
                  }}
                >
                  {maskFeedUrl(data.webcalUrl)}
                </Text>
              ) : (
                <View style={{ flex: 1 }}>
                  <Skeleton width="80%" height={10} />
                </View>
              )}
              <Pressable
                testID="cal-subscribe-copy"
                accessibilityRole="button"
                accessibilityLabel="Copy calendar link"
                disabled={!data}
                onPress={copy}
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 8,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: t.elevated,
                }}
              >
                <Copy size={16} color={t.text} strokeWidth={2} />
              </Pressable>
            </View>
            <Text style={[text.bodySm, { marginTop: 8, fontSize: 12.5, color: t.textMuted }]}>
              Works with Apple, Google and Outlook calendars. The link contains a private key, so
              only share it with people you trust.
            </Text>
            {confirmRenew ? (
              <View
                testID="cal-subscribe-renew-panel"
                style={{
                  marginTop: 12,
                  gap: 12,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: t.border,
                  backgroundColor: t.elevated,
                  padding: 14,
                }}
              >
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <AlertTriangle size={16} color={t.warn} />
                  <Text style={[text.bodySm, { flex: 1, fontSize: 13.5, color: t.text }]}>
                    The current link stops working in every calendar subscribed to it. You will need
                    to subscribe again with the new one.
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                  <Button
                    testID="cal-subscribe-renew-cancel"
                    label="Cancel"
                    variant="ghost"
                    size="sm"
                    onPress={() => setConfirmRenew(false)}
                  />
                  <Button
                    testID="cal-subscribe-renew-confirm"
                    label="Make a new link"
                    variant="danger"
                    size="sm"
                    loading={rotate.isPending}
                    onPress={renew}
                  />
                </View>
              </View>
            ) : (
              <Pressable
                testID="cal-subscribe-renew"
                accessibilityRole="button"
                disabled={!data || rotate.isPending}
                onPress={() => setConfirmRenew(true)}
                style={{ alignSelf: 'flex-start', paddingVertical: 10, marginTop: 4 }}
              >
                <Text
                  style={{
                    fontFamily: fonts.sans.medium,
                    fontSize: 14,
                    color: t.primary,
                    opacity: !data || rotate.isPending ? 0.5 : 1,
                  }}
                >
                  Make a new link
                </Text>
              </Pressable>
            )}
          </>
        )}
      </View>
    </AdaptiveSheet>
  );
}
