import {
  buildConfig,
  emptyForm,
  flattenCaps,
  formProblem,
  fromKitType,
  isProwlarrManaged,
  listKindLabel,
  polledLabel,
  seedForm,
  toKitType,
} from '@/features/settings/indexers/form';
import { parseIndexerConfig, type IndexerView } from '@/api/schemas';
import { agoLabel } from '@/features/settings/sources/common';

const view = (over: Partial<IndexerView> & { cfg: Record<string, unknown> }): IndexerView => {
  const { cfg, ...rest } = over;
  return {
    id: 1,
    kind: 'torznab',
    name: 'X',
    baseUrl: 'https://x',
    enabled: true,
    configJson: JSON.stringify({
      queryTemplate: '{title}',
      contentTypes: ['light_novel', 'audiobook'],
      categoryByContentType: {},
      pollIntervalSeconds: 900,
      ...cfg,
    }),
    lastRssAt: null,
    lastSearchAt: null,
    ...rest,
  };
};

describe('content type names', () => {
  it('maps the server vocabulary to the app and back', () => {
    expect(toKitType('light_novel')).toBe('novel');
    expect(toKitType('audiobook')).toBe('audio');
    expect(fromKitType('novel')).toBe('light_novel');
    expect(fromKitType('audio')).toBe('audiobook');
    expect(fromKitType('manga')).toBe('manga');
  });
});

describe('seedForm and buildConfig', () => {
  it('shows the interval in minutes and round-trips it as seconds', () => {
    const f = seedForm(view({ cfg: { kind: 'torznab', apiKey: '', pollIntervalSeconds: 1800 } }));
    expect(f.pollMinutes).toBe(30);
    expect(buildConfig(f)).toMatchObject({ pollIntervalSeconds: 1800 });
  });

  it('never seeds a secret and sends the keep signal for a blank one', () => {
    const f = seedForm(view({ cfg: { kind: 'torznab', apiKey: 'leak' } }));
    expect(f.apiKey).toBe('');
    expect(buildConfig(f)).toMatchObject({ kind: 'torznab', apiKey: '' });
  });

  it('keeps Prowlarr management on a torznab config', () => {
    const f = seedForm(view({ cfg: { kind: 'torznab', apiKey: '', prowlarrIndexerId: 5 } }));
    expect(buildConfig(f)).toMatchObject({ prowlarrIndexerId: 5 });
    expect(
      isProwlarrManaged(
        parseIndexerConfig(
          view({ cfg: { kind: 'torznab', apiKey: '', prowlarrIndexerId: 5 } }).configJson,
        ),
      ),
    ).toBe(true);
  });

  it('nyaa categories default to 3_1 for every chosen type', () => {
    const f = { ...emptyForm('nyaa'), categories: { comic: '3_3' } };
    expect(buildConfig(f)).toMatchObject({
      kind: 'nyaa',
      categoryByContentType: { manga: '3_1', comic: '3_3' },
    });
  });

  it('numeric kinds drop a category that is not a number', () => {
    const f = { ...emptyForm('mam'), categories: { ebook: '14', audiobook: 'x' } };
    expect(buildConfig(f)).toMatchObject({
      kind: 'mam',
      categoryByContentType: { ebook: 14 },
      searchIn: ['title'],
    });
  });

  it('a new MAM indexer starts on its own URL, template and types', () => {
    const f = emptyForm('mam');
    expect(f).toMatchObject({
      baseUrl: 'https://www.myanonamouse.net',
      queryTemplate: '{title}',
      contentTypes: ['ebook', 'audiobook'],
    });
  });
});

describe('formProblem', () => {
  it('requires a name, then a URL and key for a new indexer', () => {
    expect(formProblem(emptyForm(), false)).toBe('Name is required.');
    expect(formProblem({ ...emptyForm(), name: 'a' }, false)).toBe('URL is required.');
    expect(formProblem({ ...emptyForm(), name: 'a', baseUrl: 'u' }, false)).toMatch(/API key/);
    expect(formProblem({ ...emptyForm(), name: 'a', baseUrl: 'u', apiKey: 'k' }, false)).toBeNull();
  });

  it('lets an edit keep its stored secret', () => {
    expect(formProblem({ ...emptyForm(), name: 'a', baseUrl: 'u' }, true)).toBeNull();
  });

  it('keeps the interval inside 1 to 1440 minutes', () => {
    const ok = { ...emptyForm('nyaa'), name: 'a', baseUrl: 'u' };
    expect(formProblem({ ...ok, pollMinutes: 0 }, false)).toMatch(/at least 1/);
    expect(formProblem({ ...ok, pollMinutes: 1441 }, false)).toMatch(/at most 1440/);
    expect(formProblem({ ...ok, pollMinutes: 1440 }, false)).toBeNull();
  });
});

describe('list labels', () => {
  it('names the kind, or Prowlarr for a managed row', () => {
    expect(listKindLabel(view({ kind: 'nyaa', cfg: { kind: 'nyaa' } }))).toBe('Nyaa');
    expect(
      listKindLabel(view({ cfg: { kind: 'torznab', apiKey: '', prowlarrIndexerId: 2 } })),
    ).toBe('via Prowlarr');
  });

  it('says manual only for MAM, never polled, or how long ago', () => {
    const now = Date.parse('2026-11-23T12:00:00Z');
    const ago = (iso: string) => agoLabel(iso, now);
    expect(polledLabel({ kind: 'mam', lastRssAt: null }, ago)).toBe('manual only');
    expect(polledLabel({ kind: 'nyaa', lastRssAt: null }, ago)).toBe('never polled');
    expect(polledLabel({ kind: 'nyaa', lastRssAt: '2026-11-23T11:56:00Z' }, ago)).toBe(
      'polled 4m ago',
    );
  });

  it('agoLabel rounds down to minutes, hours and days', () => {
    const now = Date.parse('2026-11-23T12:00:00Z');
    expect(agoLabel('2026-11-23T11:59:50Z', now)).toBe('just now');
    expect(agoLabel('2026-11-23T09:00:00Z', now)).toBe('3h ago');
    expect(agoLabel('2026-11-20T12:00:00Z', now)).toBe('3d ago');
  });
});

describe('flattenCaps', () => {
  it('lists parents then subcategories with their parent name', () => {
    expect(
      flattenCaps({
        categories: [{ id: '7000', name: 'Books', subcats: [{ id: '7020', name: 'EBook' }] }],
      }),
    ).toEqual([
      { id: '7000', label: 'Books' },
      { id: '7020', label: 'Books / EBook' },
    ]);
    expect(flattenCaps(undefined)).toEqual([]);
  });
});
