import { Pressable, Text, View } from 'react-native';
import { ChevronRight, Plus } from 'lucide-react-native';
import {
  AdaptiveSheet,
  Badge,
  Banner,
  Button,
  Card,
  Field,
  Segmented,
  SecretField,
  SwitchRow,
  TestButton,
  TextField,
} from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { fonts, text } from '@/theme/typography';
import { TORRENT_CLIENT_NAME } from '@/api/schemas';
import {
  isAbsolute,
  isHttpUrl,
  portOf,
  problem,
  type Kind,
  type TorrentClientForm,
} from './useTorrentClientForm';

/**
 * The "Torrent client" and "Path mappings" cards of Download clients, plus the
 * sheets they open (a path mapping, and the confirmation of a client switch).
 * State lives in `useTorrentClientForm`.
 */
export function TorrentClientCards({ tc }: { tc: TorrentClientForm }) {
  const t = useTokens();
  const {
    d,
    set,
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
    clearProbeResult,
    onProbe,
    probing,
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
    online,
    saving,
  } = tc;
  return (
    <>
      <View style={{ gap: 20 }}>
        <Card
          title="Torrent client"
          desc="Where bookkeeprr sends downloads."
          testID="tc-card"
          action={
            savedKind !== 'none' ? (
              <Badge tone="info" size="md">
                {`${TORRENT_CLIENT_NAME[savedKind]} active`}
              </Badge>
            ) : undefined
          }
        >
          <Segmented<Kind>
            label="Torrent client"
            testID="tc-kind"
            value={d.kind}
            onChange={(kind) => set({ kind })}
            options={[
              { value: 'none', label: 'None' },
              { value: 'qbittorrent', label: 'qBittorrent' },
              { value: 'rtorrent', label: 'rTorrent' },
            ]}
          />

          {blocked ? (
            <Banner
              tone="err"
              testID="tc-blocked"
              action={{ label: 'Open Activity', onPress: openActivity }}
            >
              {`${blocked.count} ${blocked.count === 1 ? 'torrent is' : 'torrents are'} still downloading in ${name(savedKind)} - wait for them to finish or remove them.`}
            </Banner>
          ) : null}

          {d.kind === 'none' ? (
            <Text style={[text.rowSub, { color: t.textMuted }]}>
              With no torrent client bookkeeprr can search but not download.
            </Text>
          ) : null}

          {d.kind === 'qbittorrent' ? (
            <>
              <TextField
                testID="qbt-host"
                label="Host"
                mono
                value={d.qHost}
                onChangeText={(qHost) => set({ qHost })}
                placeholder="qbittorrent"
                {...(d.qHost.includes('@')
                  ? { error: 'Enter the host only, without a user name.' }
                  : { helper: 'Host name or address of the qBittorrent Web UI.' })}
              />
              <TextField
                testID="qbt-port"
                label="Port"
                mono
                value={d.qPort}
                onChangeText={(qPort) => set({ qPort: qPort.replace(/\D/g, '').slice(0, 5) })}
                keyboardType="number-pad"
                {...(portOf(d.qPort) === null ? { error: 'Enter a port from 1 to 65535.' } : {})}
              />
              <TextField
                testID="qbt-username"
                label="Username"
                value={d.qUser}
                onChangeText={(qUser) => set({ qUser })}
              />
              <SecretField
                kind="password"
                testID="qbt-password"
                label="Password"
                stored={qStored}
                value={d.qPass}
                onChangeText={(qPass) => set({ qPass })}
                hint={
                  qbtEndpointChanged && qStored
                    ? 'Changing the host, port or HTTPS clears the saved password. Replace it to keep connecting.'
                    : undefined
                }
              />
              <SwitchRow
                testID="qbt-https"
                label="Use HTTPS"
                hint="Turn on for a TLS-secured Web UI."
                on={d.qHttps}
                onChange={(qHttps) => set({ qHttps })}
              />
            </>
          ) : null}

          {d.kind === 'rtorrent' ? (
            <>
              <TextField
                testID="rt-url"
                label="XML-RPC URL"
                mono
                value={d.rUrl}
                onChangeText={(rUrl) => set({ rUrl })}
                placeholder="http://rtorrent:8000/RPC2"
                keyboardType="url"
                {...(d.rUrl.trim() !== '' && !isHttpUrl(d.rUrl)
                  ? { error: 'Use an http(s) URL without a user name in it.' }
                  : { helper: 'The full endpoint, also behind ruTorrent: /RPC2.' })}
              />
              <TextField
                testID="rt-username"
                label="Username"
                value={d.rUser}
                onChangeText={(rUser) => set({ rUser })}
                helper="Leave empty if the endpoint has no login."
              />
              <SecretField
                kind="password"
                testID="rt-password"
                label="Password"
                stored={rStored}
                value={d.rPass}
                onChangeText={(rPass) => set({ rPass })}
                hint={
                  rtEndpointChanged && rStored
                    ? 'Changing the URL clears the saved password. Replace it to keep connecting.'
                    : undefined
                }
              />
            </>
          ) : null}

          {active ? (
            <>
              <TextField
                testID="tc-download-dir"
                label="Download directory"
                mono
                value={d.dir}
                onChangeText={(dir) => set({ dir })}
                placeholder="Client default"
                helper="Optional. Where the client saves new downloads, as the client sees it. Blank uses its own default, category or label rules."
              />
              <TestButton
                testID="tc-test"
                label="Test connection"
                status={test.status}
                disabled={problem(d) !== null || !online}
                okMessage={test.message ?? 'Connected'}
                failMessage={test.message ?? 'Connection test failed.'}
                onPress={() => void onTest()}
              />
            </>
          ) : null}
        </Card>

        {active ? (
          <Card
            title="Path mappings"
            desc="Use these when the client sees your folders under different paths than bookkeeprr does, such as a container volume mounted elsewhere."
            gap={12}
            testID="tc-maps"
          >
            {d.maps.length > 0 ? (
              <View
                style={{
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: t.border,
                  overflow: 'hidden',
                }}
              >
                {d.maps.map((m, i) => (
                  <Pressable
                    key={`${m.remote}:${i}`}
                    testID={`tc-map-${i}`}
                    accessibilityRole="button"
                    accessibilityLabel={`Edit mapping ${m.remote}`}
                    onPress={() => setMapEdit({ index: i, remote: m.remote, local: m.local })}
                    style={({ pressed }) => ({
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 10,
                      minHeight: 56,
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      borderTopWidth: i === 0 ? 0 : 1,
                      borderTopColor: t.border,
                      backgroundColor: pressed ? t.hover : t.surface,
                    })}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text
                        numberOfLines={1}
                        style={{ fontFamily: fonts.mono.regular, fontSize: 12.5, color: t.text }}
                      >
                        {m.remote}
                      </Text>
                      <Text
                        numberOfLines={1}
                        style={{
                          fontFamily: fonts.mono.regular,
                          fontSize: 12,
                          color: t.textMuted,
                        }}
                      >
                        {`-> ${m.local}`}
                      </Text>
                    </View>
                    <ChevronRight size={16} color={t.textMuted} />
                  </Pressable>
                ))}
              </View>
            ) : (
              <Text style={[text.rowSub, { color: t.textMuted }]}>
                No mappings. Paths are used as the client reports them.
              </Text>
            )}
            <Button
              testID="tc-map-add"
              label="Add mapping"
              icon={Plus}
              variant="secondary"
              onPress={() => setMapEdit({ index: null, remote: '', local: '' })}
            />
            <Field label="Test a path">
              <View style={{ gap: 8 }}>
                <TextField
                  testID="tc-probe"
                  label="Path as the client reports it"
                  mono
                  value={probe}
                  onChangeText={(v) => {
                    setProbe(v);
                    clearProbeResult();
                  }}
                  placeholder="/data/torrents/manga/Berserk"
                />
                <Button
                  testID="tc-probe-run"
                  label="Check path"
                  variant="secondary"
                  disabled={probe.trim() === '' || !online}
                  loading={probing}
                  onPress={() => void onProbe()}
                />
                {probeResult ? (
                  <View testID="tc-probe-result" style={{ gap: 6 }}>
                    <Text style={{ fontFamily: fonts.mono.regular, fontSize: 12.5, color: t.text }}>
                      {probeResult.mapped}
                    </Text>
                    <Badge tone={probeResult.exists ? 'ok' : 'warn'} size="md">
                      {probeResult.exists ? 'Found on this server' : 'Not found on this server'}
                    </Badge>
                  </View>
                ) : null}
              </View>
            </Field>
          </Card>
        ) : null}
      </View>

      <AdaptiveSheet
        testID="tc-map-sheet"
        open={mapEdit !== null}
        onClose={() => setMapEdit(null)}
        label="Path mapping"
        title={mapEdit?.index === null ? 'Add mapping' : 'Edit mapping'}
        onDone={saveMapping}
        doneDisabled={mapBad}
        avoidKeyboard
      >
        {mapEdit ? (
          <>
            <View style={{ paddingHorizontal: 20, paddingBottom: 20, gap: 16 }}>
              <TextField
                testID="tc-map-remote"
                label="Client path"
                mono
                value={mapEdit.remote}
                onChangeText={(remote) => setMapEdit({ ...mapEdit, remote })}
                placeholder="/data/torrents"
                {...(mapEdit.remote.trim() !== '' && !isAbsolute(mapEdit.remote)
                  ? { error: 'Must be an absolute path.' }
                  : { helper: 'The folder as the torrent client reports it.' })}
              />
              <TextField
                testID="tc-map-local"
                label="bookkeeprr path"
                mono
                value={mapEdit.local}
                onChangeText={(local) => setMapEdit({ ...mapEdit, local })}
                placeholder="/media/downloads"
                {...(mapEdit.local.trim() !== '' && !isAbsolute(mapEdit.local)
                  ? { error: 'Must be an absolute path.' }
                  : { helper: 'The same folder as bookkeeprr sees it.' })}
              />
              {mapEdit.index !== null ? (
                <Button
                  testID="tc-map-remove"
                  label="Remove mapping"
                  variant="danger"
                  onPress={removeMapping}
                />
              ) : null}
            </View>
          </>
        ) : null}
      </AdaptiveSheet>

      <AdaptiveSheet
        testID="tc-confirm-sheet"
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        label="Switch download client"
        title={d.kind === 'none' ? `Stop using ${name(savedKind)}?` : `Switch to ${name(d.kind)}?`}
        sub={
          confirm
            ? `This removes the ${confirm.count} ${confirm.count === 1 ? 'torrent' : 'torrents'} bookkeeprr added to ${name(savedKind)}. Your library files aren't affected.`
            : undefined
        }
      >
        {confirm ? (
          <>
            <View style={{ paddingHorizontal: 20, paddingBottom: 20, gap: 16 }}>
              <SwitchRow
                testID="tc-confirm-delete-data"
                label="Also delete their downloaded data"
                hint="Frees the space the downloads use. It follows your Storage cleanup setting by default."
                on={deleteData}
                onChange={setDeleteData}
              />
              <Button
                testID="tc-confirm-switch"
                label={d.kind === 'none' ? 'Stop using it' : 'Switch client'}
                variant="danger"
                size="lg"
                loading={saving}
                onPress={() => void onConfirmSwitch()}
              />
              <Button
                testID="tc-confirm-cancel"
                label="Keep it"
                variant="ghost"
                onPress={() => setConfirm(null)}
              />
            </View>
          </>
        ) : null}
      </AdaptiveSheet>
    </>
  );
}
