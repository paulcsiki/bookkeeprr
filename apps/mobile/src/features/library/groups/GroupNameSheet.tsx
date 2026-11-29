import { useEffect, useRef, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { FolderTree } from 'lucide-react-native';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts } from '@/theme/typography';
import { Button, Sheet, SheetHeader, TabletDialog } from '@/components/kit';
import { useLayout } from '@/responsive/useLayout';

const MAX = 40;

/**
 * Name a group (mock `NameSheet`, shared by New group / New subgroup / Rename):
 * a context line ("In Library root"), a 52px sunken field with a 0/40 counter,
 * an inline error (duplicate sibling client-side, or the server's message),
 * and the primary CTA with a spinner while saving.
 */
export function GroupNameSheet({
  open,
  title,
  context,
  cta,
  busyLabel,
  initial,
  busy,
  serverError,
  taken,
  onSubmit,
  onClose,
  testID,
}: {
  open: boolean;
  title: string;
  context: string;
  cta: string;
  busyLabel: string;
  initial: string;
  busy: boolean;
  serverError: string | null;
  /** True when a sibling already uses this (trimmed) name. */
  taken: (name: string) => boolean;
  onSubmit: (name: string) => void;
  onClose: () => void;
  /** Prefix for `${testID}-sheet`, `-input`, `-confirm`, `-error`. */
  testID: string;
}) {
  const t = useTokens();
  const [value, setValue] = useState(initial);
  const [focused, setFocused] = useState(false);
  const input = useRef<TextInput>(null);
  useEffect(() => {
    if (open) setValue(initial);
  }, [open, initial]);

  const trimmed = value.trim();
  const dup = trimmed !== '' && trimmed.toLowerCase() !== initial.toLowerCase() && taken(trimmed);
  const error = dup ? 'A group with this name already exists here.' : serverError;
  const disabled = trimmed === '' || dup || busy || trimmed === initial;
  const submit = () => {
    if (!disabled) onSubmit(trimmed);
  };
  const { isTablet } = useLayout();

  const field = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        height: 52,
        paddingHorizontal: 16,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: error ? t.err : focused ? t.primary : t.input,
        backgroundColor: t.sunken,
      }}
    >
      <TextInput
        disableFullscreenUI
        ref={input}
        testID={`${testID}-input`}
        accessibilityLabel="Group name"
        value={value}
        onChangeText={setValue}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onSubmitEditing={submit}
        autoFocus={isTablet}
        autoCorrect={false}
        maxLength={MAX}
        returnKeyType="done"
        placeholder="Group name, e.g. Book club"
        placeholderTextColor={t.textMuted}
        selectionColor={t.primary}
        style={{
          flex: 1,
          height: '100%',
          padding: 0,
          fontFamily: fonts.sans.regular,
          fontSize: 16,
          color: t.text,
        }}
      />
      <Text style={{ fontFamily: fonts.mono.regular, fontSize: 11, color: t.textMuted }}>
        {`${value.length}/${MAX}`}
      </Text>
    </View>
  );
  const errorLine = error ? (
    <Text
      testID={`${testID}-error`}
      accessibilityRole="alert"
      style={{ fontFamily: fonts.sans.regular, fontSize: 13, color: t.err }}
    >
      {error}
    </Text>
  ) : null;
  const contextLine = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <FolderTree size={14} color={t.textMuted} />
      <Text style={{ fontFamily: fonts.sans.regular, fontSize: 13.5, color: t.textMuted }}>
        {context}
      </Text>
    </View>
  );

  if (isTablet) {
    // iPad alert / M3 dialog: the same field, counter, error and confirm.
    return (
      <TabletDialog
        testID={testID}
        open={open}
        onClose={onClose}
        title={title}
        body={contextLine}
        confirm={cta}
        confirmDisabled={disabled}
        busy={busy}
        onConfirm={submit}
      >
        {field}
        {errorLine ? <View style={{ marginTop: 8 }}>{errorLine}</View> : null}
      </TabletDialog>
    );
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      label={title}
      avoidKeyboard
      // Focus once the panel is in place (see Sheet `onOpened`), not autoFocus.
      onOpened={() => input.current?.focus()}
      testID={`${testID}-sheet`}
    >
      <SheetHeader title={title} onClose={onClose} />
      <View style={{ paddingHorizontal: 20, paddingBottom: 8, gap: 12 }}>
        {contextLine}
        {field}
        {errorLine}
        <Button
          testID={`${testID}-confirm`}
          size="lg"
          label={busy ? busyLabel : cta}
          loading={busy}
          disabled={disabled}
          onPress={submit}
        />
      </View>
    </Sheet>
  );
}
