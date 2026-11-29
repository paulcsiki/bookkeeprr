import { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import {
  AdaptiveSheet,
  Chip,
  ListGroup,
  ListRow,
  Spinner,
  Button,
  TextField,
  toast,
} from '@/components/kit';
import { useTokens } from '@/theme/ThemeProvider';
import { text } from '@/theme/typography';
import { apiErrorMessage } from '@/api/error-message';
import {
  granularityAsk,
  useSuwayomiLinkActions,
  useSuwayomiSettings,
  useSuwayomiSources,
} from '@/api/hooks/useSuwayomi';
import type { ManualLinkBody, SuwayomiSearchResult } from '@/api/schemas/suwayomi';
import { GranularitySheet, type GranularityChoice } from './GranularitySheet';
import { useOneSheetAtATime } from '@/components/kit/useOneSheetAtATime';
import { linkSourceOptions } from './model';

export interface LinkTarget {
  seriesId: number;
  title: string;
  /** The source the current link points at, searched first. */
  sourceId?: string | undefined;
}

/**
 * "Link <series>" sheet: pick a source, search it, link a result. Linking
 * confirms at once (a manual pick). A volume series whose chapters cannot be
 * mapped to volumes gets the "Switch to chapters?" question first.
 */
export function LinkSheet({
  target,
  onClose,
  onLinked,
}: {
  target: LinkTarget | null;
  onClose: () => void;
  onLinked: (title: string) => void;
}) {
  const t = useTokens();
  const actions = useSuwayomiLinkActions();
  const settings = useSuwayomiSettings();
  const installed = useSuwayomiSources(target !== null);
  const options = useMemo(
    () => linkSourceOptions(settings.data?.preferredSources ?? [], installed.data),
    [settings.data, installed.data],
  );
  const [picked, setPicked] = useState<string | null>(null);
  const sourceId = picked ?? target?.sourceId ?? options[0]?.id ?? '';
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ sourceId: string; items: SuwayomiSearchResult[] } | null>(
    null,
  );
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState<number | null>(null);
  const [ask, setAsk] = useState<{ body: ManualLinkBody; owned: number } | null>(null);
  // The answer to the question is being sent: the Link sheet stays away until
  // it settles (it closes for good on success, and comes back on a failure).
  const [answering, setAnswering] = useState(false);
  // A response from an older search or another source is dropped.
  const gen = useRef(0);

  useEffect(() => {
    if (target) {
      setQ(target.title);
      setPicked(null);
      setFound(null);
      setAsk(null);
    }
  }, [target?.seriesId]);

  async function search() {
    if (!target || !sourceId) return;
    const mine = ++gen.current;
    setSearching(true);
    try {
      const items = await actions.search(target.seriesId, sourceId, q.trim() || target.title);
      if (mine === gen.current) setFound({ sourceId, items });
    } catch (e) {
      if (mine === gen.current) {
        toast({ message: apiErrorMessage(e, 'Search failed.'), tone: 'err' });
      }
    } finally {
      if (mine === gen.current) setSearching(false);
    }
  }

  async function submit(body: ManualLinkBody) {
    if (!target) return;
    setSaving(body.mangaId);
    try {
      await actions.manualLink(target.seriesId, body);
      setAsk(null);
      onLinked(target.title);
    } catch (e) {
      const needs = granularityAsk(e);
      if (needs) setAsk({ body, owned: needs.ownedVolumeFiles });
      else toast({ message: apiErrorMessage(e, 'Could not link the series.'), tone: 'err' });
    } finally {
      setSaving(null);
      setAnswering(false);
    }
  }

  function choose(c: GranularityChoice) {
    if (!ask) return;
    const body: ManualLinkBody = { ...ask.body, ...c };
    setAnswering(true);
    setAsk(null);
    void submit(body);
  }

  // The volumes/chapters question replaces this sheet: one at a time, the
  // second only once the first has gone (iOS drops it otherwise).
  const sheets = useOneSheetAtATime(target !== null && !answering, ask !== null);
  const sourceName = options.find((o) => o.id === sourceId)?.name ?? '';
  const results = found && found.sourceId === sourceId ? found.items : null;
  return (
    <>
      <AdaptiveSheet
        selfScrolling
        testID="link-sheet"
        open={sheets.firstOpen}
        onClose={onClose}
        label="Link series"
        title={target ? `Link ${target.title}` : ''}
        sub="Pick the title that matches. Chapters download from this source."
        tall
        wide
        avoidKeyboard
      >
        {target ? (
          <>
            <View style={{ gap: 12, paddingBottom: 16 }}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ gap: 6, paddingHorizontal: 20 }}
              >
                {options.map((o) => (
                  <Chip
                    key={o.id}
                    testID={`link-source-${o.id}`}
                    active={o.id === sourceId}
                    onPress={() => {
                      setPicked(o.id);
                      setFound(null);
                    }}
                  >
                    {o.name}
                  </Chip>
                ))}
              </ScrollView>
              <View style={{ paddingHorizontal: 20, gap: 12 }}>
                <TextField
                  testID="link-query"
                  label=""
                  value={q}
                  onChangeText={setQ}
                  placeholder={sourceName ? `Search ${sourceName}` : 'Search'}
                  returnKeyType="search"
                  onSubmitEditing={() => void search()}
                  autoCapitalize="sentences"
                />
                <Button
                  testID="link-search"
                  label={searching ? 'Searching' : 'Search'}
                  variant="secondary"
                  loading={searching}
                  disabled={!sourceId}
                  onPress={() => void search()}
                />
                {searching && results === null ? <Spinner /> : null}
                {results === null ? (
                  <Text
                    style={[
                      text.rowSub,
                      { textAlign: 'center', color: t.textMuted, paddingVertical: 12 },
                    ]}
                  >
                    {sourceName ? `Search ${sourceName} to see matches.` : 'No sources installed.'}
                  </Text>
                ) : results.length === 0 ? (
                  <Text
                    testID="link-empty"
                    style={[
                      text.rowSub,
                      { textAlign: 'center', color: t.textMuted, paddingVertical: 12 },
                    ]}
                  >
                    No results on this source.
                  </Text>
                ) : (
                  <ListGroup first testID="link-results">
                    {results.map((r) => (
                      <ListRow
                        key={r.mangaId}
                        testID={`link-result-${r.mangaId}`}
                        label={r.title}
                        trailing={
                          <Button
                            testID={`link-pick-${r.mangaId}`}
                            label="Link"
                            size="sm"
                            loading={saving === r.mangaId}
                            disabled={saving !== null}
                            onPress={() =>
                              void submit({
                                sourceId,
                                sourceName,
                                mangaId: r.mangaId,
                                mangaTitle: r.title,
                                mangaUrl: r.url,
                                thumbnailUrl: r.thumbnailUrl,
                              })
                            }
                          />
                        }
                      />
                    ))}
                  </ListGroup>
                )}
              </View>
            </View>
          </>
        ) : null}
      </AdaptiveSheet>
      <GranularitySheet
        open={sheets.secondOpen}
        ownedVolumeFiles={ask?.owned ?? 0}
        onChoose={choose}
        onCancel={() => setAsk(null)}
      />
    </>
  );
}
