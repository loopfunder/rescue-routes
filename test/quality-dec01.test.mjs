import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { checkAgainstBase, compareEdges, evaluate } from '../tools/desk-check/schedule.mjs';
import { thumbnail } from '../tools/make-thumbs.mjs';
import { travel } from '../src/routing.js';
import { itineraries } from '../src/replay.js';
import { routeExplanation } from '../src/route-explanation.js';
import { sample, tinyCity, spec as tinySpec } from './schedule-fixtures.mjs';

const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const item = read('desk/items/f004.json');

// Duplicate coordinate records stand for counters at the same street address.
function shift() {
  return {
    id: 'paired-counters', title: 'Paired counters',
    locations: [[0, 0], [1, 0], [1, 0], [1, 1], [1, 1], [0, 1], [0, 1]]
      .map(([x, y]) => ({ x, y })),
    volunteers: Array.from({ length: 4 }, (_, i) => ({
      id: 'v0' + (i + 1), capacity_kg: 60, shift_window: [360, 600], home_loc: 0,
    })),
    orders: Array.from({ length: 16 }, (_, i) => ({
      id: 'o' + String(i + 1).padStart(3, '0'), weight_kg: 15, service_min: 1,
      max_transit_min: 45, pickup_window: [360, 600], dropoff_window: [360, 600],
      pickup_loc: 1 + i % 2, dropoff_loc: 3 + i % 4,
    })),
  };
}

function dispatch(city, id, relabel = false, alternateCrews = 0) {
  const routes = city.volunteers.map((v, crew) => {
    const orders = city.orders.slice(4 * crew, 4 * crew + 4);
    const visits = relabel ? [1, 0, 3, 2] : [0, 1, 2, 3];
    const deliveries = crew < alternateCrews ? [visits[0], visits[2], visits[1], visits[3]] : visits;
    let time = 360;
    let location = v.home_loc;
    const visit = (i, action) => {
      const order = orders[i];
      const next = order[action + '_loc'];
      const arrival = time + travel(city, location, next);
      location = next;
      time = arrival + order.service_min;
      return { order: order.id, action, arrive_min: arrival };
    };
    return { volunteer: v.id, stops: [
      ...visits.map((i) => visit(i, 'pickup')), ...deliveries.map((i) => visit(i, 'dropoff')),
    ] };
  });
  return { id, instance: city.id, title: 'Two pantry counters',
    notes: relabel ? 'Pool order o001 with o002 on volunteer v01.' :
      'Pool order o002 with o001 on volunteer v01.', routes };
}

function setup(t, city = shift(), baseSpec = item.spec) {
  const root = mkdtempSync('./scratch-case-quality-');
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const existing = join(root, 'schedules');
  const specs = join(root, 'desk/items');
  for (const dir of [existing, specs, join(root, 'instances')]) mkdirSync(dir, { recursive: true });
  const write = (path, value) => writeFileSync(path, JSON.stringify(value));
  write(join(root, 'instances', city.id + '.json'), city);
  write(join(root, 'desk/legacy.json'), []);
  function floor(id, pct) {
    write(join(specs, id + '.json'), { item_id: id, slot_path: 'schedules/' + id + '.json',
      spec: { ...baseSpec, instance: city.id, min_distance_pct: pct } });
  }
  for (const id of ['f004', 'f005']) floor(id, 12);
  const check = (piece) => checkAgainstBase({ existing, specs, itemId: piece.id, text: JSON.stringify(piece) });
  return { city, floor, check, peer: (p) => write(join(existing, p.id + '.json'), p) };
}

test('the relabeled Git fixture passes replay and reaches the peer link comparison', (t) => {
  const { check, peer, floor } = setup(t, tinyCity(), tinySpec);
  floor('f001', 12);
  floor('f002', 12);
  const copy = sample('f002', 'v02');
  assert.match(check(copy).explanation, /^V02 collects o002 with o001 still aboard/);
  peer(sample('f001'));
  assert.throws(() => check(copy), /too similar to schedules\/f001\.json: 0 of 5 route links differ; need 12 percent/);
});

test('actual admission requires a route explanation even when all six targets pass', (t) => {
  const { city, check } = setup(t);
  const piece = dispatch(city, 'f004');
  for (const notes of [piece.notes, 'Start with o001 on volunteer v01']) {
    const { stats } = check({ ...piece, notes });
    assert.deepEqual([stats.kg, stats.completed, stats.volunteers, stats.pooled], [240, 16, 4, 12]);
  }
  for (const notes of ['A', 'Great work with great results.', 'Pickup pickup pickup pickup.',
    'Pool the donations.',
    'Stagger departures to avoid crowding at the pantry.',
    'Use the return trip for delivery at the depot.',
    'Start with o002 to collect the first pantry load.',
    'Pool the donations but finish with o999.']) {
    assert.throws(() => check({ ...piece, notes }), /notes/, notes);
  }
});

test('a staggered start or a verified final delivery can explain the same plan', (t) => {
  const { city, check } = setup(t);
  const piece = dispatch(city, 'f004');
  assert.throws(() => check({ ...piece, notes: 'Stagger departures between drivers.' }), /same minute/);
  for (const stop of piece.routes[1].stops) stop.arrive_min++;
  for (const notes of ['Stagger departures between drivers.', 'Finish with o004 on volunteer v01.']) {
    assert.equal(check({ ...piece, notes }).stats.kg, 240);
  }
  assert.throws(() => check({ ...piece, notes: 'Finish with o001 on volunteer v01.' }), /actual finish order/);
});

test('complete statements have exact punctuation, spacing and note boundaries', (t) => {
  const { city, check } = setup(t);
  const piece = dispatch(city, 'f004');
  const base = 'START WITH O001 ON VOLUNTEER V01.';
  const padded = base.replace(' ', ' '.repeat(281 - base.length));
  assert.equal(padded.length, 280);
  for (const notes of [base, padded, base.slice(0, -1)]) {
    assert.equal(check({ ...piece, notes }).explanation,
      'V01 starts with o001. Pickup service begins at 06:01.');
  }
  for (const notes of [padded.replace(' ', '  '), base + '.', base + ' ', ' ' + base,
    base.replace('.', ' .'), base.replace(' ', '\t'), base + '\n', base.replace(' ', '\u00a0'),
    base.replace('001', '01'), base.replace('V01', 'V001'), base.replace('01.', '99.'),
    base + ' Never.', 'Start with o001 on volunteer v01 and finish with o004 on volunteer v01.']) {
    assert.throws(() => check({ ...piece, notes }), /notes/);
  }
});

test('historic seed prose selects verified facts only for its original slot', () => {
  for (const [id, fact] of [
    ['f001', 'V01 collects o011 with o016 still aboard. The load reaches 37 kg.'],
    ['f002', 'V01 collects o001 with o041 still aboard. The load reaches 29 kg.'],
    ['f003', 'V01 leaves at 16:15 and V02 leaves at 16:24.'],
  ]) {
    const piece = read('schedules/' + id + '.json');
    const city = read('instances/' + piece.instance + '.json');
    const routes = itineraries(city, piece);
    assert.equal(routeExplanation(piece.notes, routes, city, id), fact);
    for (const other of ['f001', 'f002', 'f003', 'f004'].filter((slot) => slot !== id))
      assert.throws(() => routeExplanation(piece.notes, routes, city, other), /notes/);
    for (const notes of [piece.notes.toLowerCase(), piece.notes + ' More.', 'We never pool bakery donations.'])
      assert.throws(() => routeExplanation(notes, routes, city, id), /notes/);
    assert.throws(() => routeExplanation(piece.notes, routes.slice(-1), city, id), /notes/);
  }
});

test('the base inventory also validates a peer explanation', (t) => {
  const { city, check, peer } = setup(t);
  peer({ ...dispatch(city, 'f005', true, 4), notes: 'A' });
  assert.throws(() => check(dispatch(city, 'f004')), /notes/);
});

for (const notes of [
  'Pooling bakery donations never happens on this route.',
  'Pool bakery donations separately, one at a time.',
  'Staggering departures would be a mistake because every volunteer leaves together.',
  'Start with o001 on volunteer v01 because the ovens are cold.',
  'Finish with o004 on volunteer v01. Start with o001 on volunteer v01.',
  'Pool order o002 with o001 on volunteer v01. Extra commentary.',
  'Pool the bakery donations and finish with o999.',
  'Start with o001 to collect the first pantry load.',
  'Stagger departures between drivers only on weekends.',
  'Delivery at the depot, perhaps.',
  'We never pool bakery donations.',
  'Donations stay dry. Pair your socks.',
  'Pool bakery donations and finish  with o999.',
  'Start with o001. This route has a route.',
  'Start with o001 on volunteer v02.',
]) {
  test('rejects the unsupported route note "' + notes + '" as candidate and peer', (t) => {
    const { city, check, peer } = setup(t);
    const piece = dispatch(city, 'f004');
    assert.throws(() => check({ ...piece, notes }), /notes/);
    peer({ ...piece, notes });
    assert.throws(() => check(dispatch(city, 'f005', true, 4)), /notes/);
  });
}

test('detail uses the checked overlap, including the actual orders and load', (t) => {
  const { city, check } = setup(t);
  const piece = dispatch(city, 'f004');
  assert.equal(check(piece).explanation,
    'V01 collects o002 with o001 still aboard. The load reaches 30 kg.');
  const alternate = dispatch(city, 'f004', true);
  assert.equal(check(alternate).explanation,
    'V01 collects o001 with o002 still aboard. The load reaches 30 kg.');
});

test('scoped endpoint and staggered notes identify the replay service and departure times', (t) => {
  const { city, check } = setup(t);
  const piece = dispatch(city, 'f004');
  for (const stop of piece.routes[1].stops) stop.arrive_min += 3;
  for (const [notes, expected] of [
    ['Start  with o001 on volunteer v01.', 'V01 starts with o001. Pickup service begins at 06:01.'],
    ['Finish with o004 on volunteer v01.', 'V01 finishes with o004. Delivery service begins at 06:10.'],
    ['Stagger departures between drivers.', 'V01 leaves at 06:00 and V02 leaves at 06:03.'],
  ]) assert.equal(check({ ...piece, notes }).explanation, expected);
});

test('a named pooled pickup must find the specified order aboard that volunteer', (t) => {
  const { city, check } = setup(t);
  const piece = dispatch(city, 'f004');
  const attempt = (notes) => check({ ...piece, notes });
  assert.equal(attempt('Pool order o008 with o006 on volunteer v02.').explanation,
    'V02 collects o008 with o006 still aboard. The load reaches 60 kg.');
  for (const notes of [
    'Pool order o008 with o006 on volunteer v01.',
    'Pool order o006 with o008 on volunteer v02.',
    'Pool order o008 with o008 on volunteer v02.',
    'Pool order o008 with o001 on volunteer v02.',
    'Pool order o008 with o006 on volunteer v02. Finish with o999.',
  ]) assert.throws(() => attempt(notes), /notes/);
});

test('an earlier delivery clears the load and a delivery at home is distinct from the drive back', () => {
  const city = tinyCity();
  const piece = sample();
  city.orders[1].pickup_loc = 2;
  city.orders[1].dropoff_loc = 0;
  piece.routes[0].stops = [
    { order: 'o001', action: 'pickup', arrive_min: 362 },
    { order: 'o001', action: 'dropoff', arrive_min: 365 },
    { order: 'o002', action: 'pickup', arrive_min: 366 },
    { order: 'o002', action: 'dropoff', arrive_min: 371 },
  ];
  assert.equal(evaluate(piece, city).stats.pooled, 0);
  const replay = itineraries(city, piece);
  assert.throws(() => routeExplanation('Pool order o002 with o001 on volunteer v01.', replay, city), /aboard/);
  assert.equal(routeExplanation('Delivery at the depot.', replay, city),
    'V01 delivers o002 at the home depot at 06:11.');
  const soloCity = tinyCity();
  const soloReplay = itineraries(soloCity, sample());
  assert.throws(() => routeExplanation('Stagger departures between drivers.', soloReplay, soloCity),
    /all volunteers leave at the same minute/);
  assert.throws(() => routeExplanation('Delivery at the depot.', soloReplay, soloCity),
    /no volunteer brings a donation home/);
  city.orders[1].pickup_loc = city.orders[1].dropoff_loc;
  piece.routes[0].stops[2].arrive_min = 370;
  evaluate(piece, city);
  assert.throws(() => routeExplanation('Delivery at the depot.', itineraries(city, piece), city),
    /no volunteer brings a donation home/);
});

test('all three named forms in the format guide resolve on its complete bakery example', () => {
  const guide = readFileSync('docs/FORMAT.md', 'utf8');
  const piece = JSON.parse(guide.match(/^`{3}json\n([\s\S]*?)\n`{3}/m)[1]);
  const city = read('instances/' + piece.instance + '.json');
  const routes = itineraries(city, piece);
  const forms = [...guide.matchAll(/^\| `((?:Pool order|Start with|Finish with) [^`]+)` \|/gm)];
  assert.equal(forms.length, 3);
  assert.deepEqual(forms.map(([, notes]) => routeExplanation(notes, routes, city)), [
    'V01 collects o011 with o016 still aboard. The load reaches 37 kg.',
    'V01 starts with o016. Pickup service begins at 06:41.',
    'V01 finishes with o021. Delivery service begins at 07:19.',
  ]);
});

test('renaming co-located donations leaves the preview and driven legs identical', (t) => {
  const { city, check, peer } = setup(t);
  const first = dispatch(city, 'f004');
  const second = dispatch(city, 'f005', true);
  const a = evaluate(first, city);
  const b = evaluate(second, city);
  assert.deepEqual(a.stats, b.stats);
  assert.equal(thumbnail(city, item, first), thumbnail(city, item, second));
  compareEdges(a.edges, b.edges, 12, second.id);
  peer(second);
  assert.throws(() => check(first), /0 of 16 driven legs differ.*12 percent/);
});

for (const reverse of [false, true]) {
  test('two crews revisit the second pantry at the exact physical floor, reversed=' + reverse, (t) => {
    const { city, check, peer, floor } = setup(t);
    const first = dispatch(city, 'f004');
    const second = dispatch(city, 'f005', true, 2);
    assert.notEqual(thumbnail(city, item, first), thumbnail(city, item, second));
    const [candidate, other] = reverse ? [second, first] : [first, second];
    peer(other);
    floor('f005', 20);
    check(candidate);
    floor('f005', 21);
    assert.throws(() => check(candidate), /4 of 20 driven legs differ.*21 percent/);
  });
}
