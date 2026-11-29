import { saveStateOf, saveStateMessage } from '@/features/reader/SaveDot';
import { dimOpacity, warmOpacity } from '@/features/reader/LightOverlay';
import {
  chapterBounds,
  chapterIndexAt,
  hoursMinutes,
  mmss,
  nextSpeed,
} from '@/features/reader/lib/audio-chapters';
import { finishedStats } from '@/features/reader/FinishedView';
import type { ReaderManifest } from '@/api/schemas';

describe('save indicator state', () => {
  it('is offline when the phone is offline or the last write failed', () => {
    expect(saveStateOf(false, 'saved')).toBe('offline');
    expect(saveStateOf(true, 'failed')).toBe('offline');
    expect(saveStateOf(true, 'saving')).toBe('saving');
    expect(saveStateOf(true, 'saved')).toBe('saved');
    expect(saveStateMessage('offline')).toMatch(/kept on this phone/);
  });
});

describe('light overlays', () => {
  it('dims up to 55% and warms up to 40%', () => {
    expect(dimOpacity(1)).toBe(0);
    expect(dimOpacity(0)).toBeCloseTo(0.55);
    expect(warmOpacity(0)).toBe(0);
    expect(warmOpacity(1)).toBeCloseTo(0.4);
    expect(warmOpacity(5)).toBeCloseTo(0.4);
  });
});

describe('audio chapters', () => {
  const ch = [
    { title: 'One', sec: 0 },
    { title: 'Two', sec: 600 },
    { title: 'Three', sec: 1500 },
  ];
  it('finds the chapter and its bounds', () => {
    expect(chapterIndexAt(ch, 0)).toBe(0);
    expect(chapterIndexAt(ch, 900)).toBe(1);
    expect(chapterBounds(ch, 1, 2000)).toEqual({ start: 600, len: 900 });
    expect(chapterBounds(ch, 2, 2000)).toEqual({ start: 1500, len: 500 });
  });
  it('formats times and steps speeds', () => {
    expect(mmss(1268)).toBe('21:08');
    expect(mmss(3725)).toBe('1:02:05');
    expect(hoursMinutes(58200)).toBe('16h 10m');
    expect(nextSpeed(1)).toBe(1.2);
    expect(nextSpeed(1.25)).toBe(1.5);
    expect(nextSpeed(2)).toBe(0.8);
  });
});

describe('finishedStats', () => {
  const base = {
    readableKey: 'page:file:1',
    contentType: 'manga',
    reader: 'comics',
    format: 'cbz',
    title: 'Vinland Saga',
    seriesId: 1,
    pageCount: 212,
    progress: {
      readableKey: 'page:file:1',
      position: 1,
      locator: null,
      finished: true,
      restartedFromFinish: false,
    },
  } as ReaderManifest;
  it('shows pages for comics and length for audio', () => {
    expect(finishedStats(base, 168, '76 pp/day').map((s) => s.value)).toEqual([
      '2h 48m',
      '212',
      '76 pp/day',
      'Today',
    ]);
    const audio = finishedStats(
      { ...base, reader: 'audio', format: 'audio', totalSec: 58200 },
      30,
      '-',
    );
    expect(audio[0]).toEqual({ label: 'Listened', value: '30m' });
    expect(audio[1]).toEqual({ label: 'Length', value: '16h 10m' });
  });
});
