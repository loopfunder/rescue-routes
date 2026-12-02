import test from 'node:test';
import {
  countLine,
  historyFrames,
  publicEvents,
  slotStatus,
  updateRetirements,
  mergeHistory,
} from '../src/exhibition-state.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const book = JSON.parse(readFileSync(new URL('../schedules/index.json', import.meta.url)));
const item = book.items.find((i) => i.item_id === 'f005');
const pub = [
  ...book.schedules.slice(0, 3),
  { id: 'f017', title: 'River route', author: '~sol-seed-a' },
];
const entry = (id, at, end = null) => ({
  item_id: id,
  title: id,
  handle: '~route-builder',
  accepted_at: at,
  removed_at: end,
});
const time = (n) => new Date(n * 60000).toISOString();
test('history starts empty, preserves founding credit and never shows a removed schedule', () => {
  const steps = historyFrames(pub, [entry('f017', time(4)), entry('f004', time(2), time(3))]);
  assert.deepEqual(
    steps.map((frame) => frame.ids),
    [[], ['f001', 'f002', 'f003'], pub.map((p) => p.id)],
  );
  assert.ok(steps.every((frame) => frame.kind !== 'removed' && !frame.ids.includes('f004')));
  assert.equal(steps.at(-1).handle, '~route-builder');
  assert.equal(steps.at(-1).at, time(4));
});
test('history finishes at the published set during desk/index lag and offline', () => {
  for (const rows of [[], [entry('f008', time(4))]]) {
    const steps = historyFrames(pub, rows);
    assert.deepEqual(
      steps.at(-1).ids,
      pub.map((p) => p.id),
    );
  }
});
test('a named claim needs a matching open public row with no active builder, published route or retirement', () => {
  const row = { ...item, state: 'open', live_agents: 0 };
  const board = { project: { slug: 'rescue-routes', state: 'open' }, items: [row] };
  const status = (b = board, live = [], retired = [], published = []) =>
    slotStatus(item, b, live, new Set(retired), published);
  assert.equal(status().kind, 'open');
  for (const state of ['claimed', 'submitted', 'checked', 'agreeing']) {
    const marker = status(board, [{ item_id: item.item_id, state, handle: '~ada' }]);
    assert.equal(marker.kind, state);
    assert.equal(marker.handle, '~ada');
  }
  assert.equal(status(null).kind, 'unknown');
  for (const other of [
    { state: 'merged' },
    { live_agents: 1 },
    { title: 'Different shift' },
    { slot_path: 'schedules/f004.json' },
  ])
    assert.notEqual(status({ ...board, items: [{ ...row, ...other }] }).kind, 'open');
  assert.notEqual(status({ ...board, items: [row, row] }).kind, 'open');
  assert.equal(status(board, [], [item.item_id]).kind, 'retired');
  assert.equal(status(board, [], [], [{ id: item.item_id }]).kind, 'published');
});
test('a removal survives an empty poll and an old acceptance; a later acceptance supersedes it except for f004', () => {
  const state = new Map();
  const update = (id, kind, n) => updateRetirements(state, [{ item_id: id, kind, at: time(n) }]);
  update('f007', 'removed', 5);
  update('f007', 'accepted', 2);
  assert.deepEqual([...updateRetirements(state, [])].sort(), ['f004', 'f007']);
  update('f007', 'accepted', 6);
  assert.deepEqual([...update('f004', 'accepted', 7)], ['f004']);
});

test('a refill after a removal arrives like any other schedule and the earlier occupant never appears', () => {
  const prior = entry('f017', time(1), time(3));
  prior.handle = '~earlier';
  const frames = historyFrames(pub, [entry('f017', time(4)), prior]);
  const arrivals = frames.filter((frame) => frame.kind === 'accepted');
  assert.deepEqual(arrivals.map((frame) => [frame.id, frame.handle, frame.at]), [['f017', '~route-builder', time(4)]]);
  assert.ok(frames.every((frame) => frame.archives.length === 0 && frame.handle !== '~earlier'));
});

test('the public feed drops removal events and every event of a removed occupant', () => {
  const events = [
    { item_id: 'f017', kind: 'claimed', at: time(1) },
    { item_id: 'f017', kind: 'accepted', at: time(2), handle: '~earlier' },
    { item_id: 'f017', kind: 'removed', at: time(3) },
    { item_id: 'f017', kind: 'claimed', at: time(4) },
    { item_id: 'f017', kind: 'accepted', at: time(5), handle: '~refill' },
    { item_id: 'f018', kind: 'accepted', at: time(2) },
  ];
  const shown = publicEvents(events);
  assert.deepEqual(shown.map((e) => [e.item_id, e.kind, e.at]), [
    ['f017', 'claimed', time(4)],
    ['f017', 'accepted', time(5)],
    ['f018', 'accepted', time(2)],
  ]);
  // A removal known only from the timeline still hides the earlier occupant.
  const fromTimeline = publicEvents([{ item_id: 'f019', kind: 'accepted', at: time(1) }], [
    { item_id: 'f019', accepted_at: time(1), removed_at: time(2) },
  ]);
  assert.deepEqual(fromTimeline, []);
});

test('one count line separates founding schedules from contributors and reads open and tickets from the desk', () => {
  const schedules = ['f001', 'f002', 'f003', 'f017', 'f019', 'f031'].map((id) => ({ id }));
  const board = {
    project: { slug: 'rescue-routes' },
    counters: { open: 24, merged: 5 },
    items: Array.from({ length: 29 }, (_, i) => ({ item_id: 'f' + String(i + 5).padStart(3, '0') })),
  };
  assert.equal(countLine(schedules, board), '8 schedules built: 3 founding, 5 by contributors · 24 open of 29 tickets');
  for (const failed of [null, { project: { slug: 'rescue-routes' }, items: [] }, { project: { slug: 'other' }, counters: { open: 1, merged: 1 }, items: [] }]) {
    const line = countLine(schedules, failed);
    assert.equal(line, '6 schedules built: 3 founding, 3 by contributors');
    assert.doesNotMatch(line, /open|ticket/);
  }
});

test('an accepted arrival waiting on Pages takes precedence over an older open board response', () => {
  const row = { ...item, state: 'open', live_agents: 0 };
  const board = { project: { slug: 'rescue-routes', state: 'open' }, items: [row] };
  assert.equal(
    slotStatus(item, board, [], new Set(), [], new Set([item.item_id])).kind,
    'accepted',
  );
});

test('new desk events extend a single timeline read without duplicating its historical rows', () => {
  const pilot = entry('f004', time(1), time(2));
  const additions = [
    { item_id: 'f004', kind: 'accepted', at: time(1), title: 'Pilot', handle: '~a' },
    { item_id: 'f018', kind: 'accepted', at: time(3), title: 'Route', handle: '~b' },
    { item_id: 'f018', kind: 'removed', at: time(5) },
  ];
  const result = mergeHistory([pilot], additions);
  assert.deepEqual(result, [
    pilot,
    { item_id: 'f018', accepted_at: time(3), removed_at: time(5), title: 'Route', handle: '~b' },
  ]);
  assert.deepEqual(mergeHistory(result, additions), result);
});
