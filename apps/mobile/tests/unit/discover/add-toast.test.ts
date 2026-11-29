import { addedDescription, createdMonitoring, createdSeriesId } from '@/features/discover/addToast';

it('manga, comic and light novel future adds say what is watched', () => {
  expect(addedDescription('manga', 'future')).toBe(
    'Watching for new volumes. Earlier volumes are not monitored.',
  );
  expect(addedDescription('novel', 'future')).toBe(
    'Watching for new volumes. Earlier volumes are not monitored.',
  );
  expect(addedDescription('comic', 'future')).toBe(
    'Watching for new issues. Earlier issues are not monitored.',
  );
});

it('ebook and audiobook search straight away', () => {
  expect(addedDescription('ebook', 'future')).toBe('Searching for it now.');
  expect(addedDescription('audio', 'all')).toBe('Searching for it now.');
});

it('an explicit all says releases are searched', () => {
  expect(addedDescription('manga', 'all')).toBe('Searching for releases now.');
  expect(addedDescription('manga', 'none')).toBeUndefined();
});

it('reads the id from { id } or a full row, else null', () => {
  expect(createdSeriesId({ id: 7 })).toBe('7');
  expect(createdSeriesId({ id: 'abc', title: 'x' })).toBe('abc');
  expect(createdSeriesId({})).toBeNull();
  expect(createdSeriesId(null)).toBeNull();
});

// Quick add sends `auto`; the toast reads what the server stored when the reply says.
test('createdMonitoring reads the concrete mode from a created row', () => {
  expect(createdMonitoring({ id: 1, monitoring: 'all' })).toBe('all');
  expect(createdMonitoring({ id: 1, monitoring: 'future' })).toBe('future');
  expect(createdMonitoring({ id: 1 })).toBeNull();
  expect(createdMonitoring({ id: 1, monitoring: 'auto' })).toBeNull();
  expect(createdMonitoring(null)).toBeNull();
});
