import {
  META_SOURCES,
  attentionCount,
  isConfigurable,
  metaSource,
  metaStatus,
  type MetaContext,
} from '@/features/settings/sources/metadata';

const ALL_ON = {
  anilist: true,
  mal: true,
  mangadex: true,
  comicvine: true,
  openlibrary: true,
  audnex: true,
  novelupdates: true,
};
const ctx = (over: Partial<MetaContext> = {}): MetaContext => ({
  on: ALL_ON,
  stored: { mal: false, comicvine: false, googlebooks: false, nyt: false },
  flareSet: false,
  ...over,
});

describe('metaStatus', () => {
  it('a source that is switched off reads Off whatever it needs', () => {
    const c = ctx({ on: { ...ALL_ON, comicvine: false } });
    expect(metaStatus(metaSource('comicvine'), c)).toEqual({ tone: 'neutral', label: 'Off' });
  });

  it('flags the sources that cannot work yet', () => {
    expect(metaStatus(metaSource('mal'), ctx())).toEqual({
      tone: 'warn',
      label: 'Needs client ID',
    });
    expect(metaStatus(metaSource('comicvine'), ctx())).toEqual({
      tone: 'warn',
      label: 'Needs key',
    });
    expect(metaStatus(metaSource('novelupdates'), ctx())).toEqual({
      tone: 'warn',
      label: 'Needs FlareSolverr',
    });
  });

  it('is Ready once the key or FlareSolverr is stored', () => {
    const c = ctx({
      stored: { mal: true, comicvine: true, googlebooks: false, nyt: false },
      flareSet: true,
    });
    for (const id of ['mal', 'comicvine', 'novelupdates'] as const) {
      expect(metaStatus(metaSource(id), c)).toEqual({ tone: 'ok', label: 'Ready' });
    }
  });

  it('Google Books and NYT work or sit idle without a key, never warn', () => {
    expect(metaStatus(metaSource('googlebooks'), ctx())).toEqual({
      tone: 'neutral',
      label: 'No key',
    });
    expect(metaStatus(metaSource('nyt'), ctx())).toEqual({ tone: 'neutral', label: 'No key' });
    const c = ctx({ stored: { mal: false, comicvine: false, googlebooks: true, nyt: true } });
    expect(metaStatus(metaSource('googlebooks'), c).label).toBe('Ready');
    expect(metaStatus(metaSource('nyt'), c).label).toBe('Ready');
  });

  it('keyless sources are Ready', () => {
    for (const id of ['anilist', 'mangadex', 'openlibrary', 'audnex'] as const) {
      expect(metaStatus(metaSource(id), ctx()).label).toBe('Ready');
    }
  });
});

describe('page model', () => {
  it('counts the sources that need attention', () => {
    expect(attentionCount(ctx())).toBe(3);
    expect(
      attentionCount(
        ctx({
          stored: { mal: true, comicvine: true, googlebooks: false, nyt: false },
          flareSet: true,
        }),
      ),
    ).toBe(0);
  });

  it('only the seven search providers have a switch', () => {
    expect(META_SOURCES.filter((s) => s.toggle)).toHaveLength(7);
    expect(metaSource('googlebooks').toggle).toBeUndefined();
    expect(metaSource('nyt').toggle).toBeUndefined();
  });

  it('a row is configurable when it has a key or needs FlareSolverr', () => {
    expect(META_SOURCES.filter(isConfigurable).map((s) => s.id)).toEqual([
      'mal',
      'comicvine',
      'googlebooks',
      'nyt',
      'novelupdates',
    ]);
  });

  it('every source serves at least one content type', () => {
    for (const s of META_SOURCES) expect(s.types.length).toBeGreaterThan(0);
  });
});
