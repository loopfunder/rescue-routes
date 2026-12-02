import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, rmSync, symlinkSync, truncateSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import {
  checkAgainstBase,
  compareEdges,
  evaluate,
  loadCity,
  loadSpec,
  meetFloor,
  limits,
} from '../tools/desk-check/schedule.mjs';
import { sample, spec, tinyCity } from './schedule-fixtures.mjs';
const cli = (args) =>
  spawnSync(process.execPath, ['tools/desk-check/schedule.mjs', ...args], {
    encoding: 'utf8',
    timeout: 20000,
  });
function fixture(t) {
  const root = mkdtempSync('./scratch-case-');
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ['schedules', 'desk/items', 'instances'])
    mkdirSync(join(root, dir), { recursive: true });
  const write = (p, data) => writeFileSync(join(root, p), JSON.stringify(data));
  write('desk/legacy.json', []);
  write('instances/tiny.json', tinyCity());
  for (const id of ['f001', 'f002', 'f004'])
    write('desk/items/' + id + '.json', {
      item_id: id,
      slot_path: 'schedules/' + id + '.json',
      spec,
    });
  return {
    root,
    write,
    existing: join(root, 'schedules'),
    specs: join(root, 'desk/items'),
    itemId: 'f002',
  };
}
const mutations = [
  ['bad id', (p) => (p.id = 'f034'), /slot id/],
  ['unknown field', (p) => (p.points = 100), /exactly/],
  ['extra route field', (p) => (p.routes[0].points = 1), /exactly/],
  ['extra stop field', (p) => (p.routes[0].stops[0].weight_kg = 100), /exactly/],
  ['unknown instance', (p) => (p.instance = 'other'), /instance/],
  ['empty title', (p) => (p.title = ''), /title/],
  ['markup', (p) => (p.notes = '<b>food<\/b>'), /notes/],
  ['trailing newline', (p) => (p.title += '\n'), /title/],
  ['unknown volunteer', (p) => (p.routes[0].volunteer = 'v00'), /volunteer/],
  ['duplicate volunteer', (p) => p.routes.push(p.routes[0]), /volunteer/],
  ['empty route', (p) => (p.routes[0].stops = []), /empty/],
  ['empty fleet', (p) => (p.routes = []), /routes/],
  ['too many volunteers', (p) => (p.routes = Array(36).fill(p.routes[0])), /35/],
  ['too many stops', (p) => (p.routes[0].stops = Array(501).fill(p.routes[0].stops[0])), /500/],
  ['unknown order', (p) => (p.routes[0].stops[0].order = 'other'), /known order/],
  ['invalid action', (p) => (p.routes[0].stops[0].action = 'exchange'), /action/],
  ['noninteger', (p) => (p.routes[0].stops[0].arrive_min = 362.5), /integer/],
  ['after midnight', (p) => (p.routes[0].stops[0].arrive_min = 1441), /1440/],
  ['first stop unreachable', (p) => p.routes[0].stops[0].arrive_min--, /earliest/],
  ['impossible later leg', (p) => p.routes[0].stops[2].arrive_min--, /earliest/],
  ['late pickup', (p, c) => (c.orders[0].pickup_window[1] = 361), /window/],
  ['late delivery', (p, c) => (c.orders[0].dropoff_window[1] = 365), /window/],
  ['stale load', (p, c) => (c.orders[0].max_transit_min = 2), /transit/],
  ['capacity by one', (p, c) => (c.volunteers[0].capacity_kg = 11), /capacity/],
  ['missed return', (p, c) => (c.volunteers[0].shift_window[1] = 371), /shift end/],
  ['open load', (p) => p.routes[0].stops.pop(), /every pickup/],
  ['duplicate pickup', (p) => (p.routes[0].stops[1].order = 'o001'), /repeated/],
  ['orphan drop', (p) => p.routes[0].stops.shift(), /pickup/],
  ['duplicate delivery', (p) => p.routes[0].stops.push(p.routes[0].stops.at(-1)), /pickup/],
  [
    'split donation',
    (p) => {
      const stop = p.routes[0].stops.pop();
      p.routes.push({ volunteer: 'v02', stops: [stop] });
    },
    /every pickup/,
  ],
  [
    'repeated across volunteers',
    (p) => p.routes.push({ ...p.routes[0], volunteer: 'v02' }),
    /repeated/,
  ],
  ['wait for counter to open', (p, c) => (c.orders[0].pickup_window[0] = 370), /earliest/],
];
for (const [label, mutate, reason] of mutations)
  test('rejects ' + label, () => {
    const p = sample(),
      c = tinyCity();
    mutate(p, c);
    assert.throws(() => evaluate(p, c), reason);
  });
test('strict bytes, number spellings, keys, depth and file mode', (t) => {
  const ctx = fixture(t),
    p = join(ctx.root, 'f004.json'),
    body = JSON.stringify(sample('f004')),
    args = [p, '--existing', ctx.existing, '--specs', ctx.specs];
  for (const [bytes, message] of [
    [Buffer.from([255]), /UTF-8/],
    [Buffer.from([239, 187, 191, 123]), /byte order/],
    ['\0', /NUL/],
    [body.padEnd(65537), /too large/],
    [body.replace('"id":', '"id":"f002","id":'), /duplicate/],
    [body.replace('362', '362.00000000000000001'), /integer/],
    [body.replace('362', '3.62e2'), /integer/],
    ['{"__proto__":0}', /forbidden/],
    ['[[[[[[1]]]]]]', /nesting/],
    ['{} garbage', /trailing/],
    ['{', /expected/],
    ['', /unexpected/],
  ]) {
    writeFileSync(p, bytes);
    const r = cli(args);
    assert.equal(r.status, 1);
    assert.match(r.stdout, message);
  }
  writeFileSync(p, body.padEnd(65536));
  assert.equal(cli(args).status, 0);
  assert.equal(cli([...args, '--id', 'f001']).status, 1);
  rmSync(p);
  symlinkSync('instances/tiny.json', p);
  assert.match(cli(args).stdout, /symlink/);
});
test('all numeric floors are inclusive and explain a one-unit shortfall', () => {
  const { stats } = evaluate(sample(), tinyCity()),
    s = { ...spec };
  for (const [key, metric] of limits) s[key] = stats[metric];
  meetFloor(stats, s);
  for (const [key] of limits)
    assert.throws(
      () => meetFloor(stats, { ...s, [key]: s[key] + (key.startsWith('min') ? 1 : -1) }),
      /needs at/,
    );
});
test('distance is symmetric and exact at the integer percentage boundary', () => {
  const a = new Set(['a', 'b', 'c', 'd']),
    b = new Set(['a', 'b', 'c', 'd', 'e']);
  compareEdges(a, b, 20, 'f001');
  compareEdges(b, a, 20, 'f001');
  assert.throws(() => compareEdges(a, b, 21, 'f001'), /1 of 5/);
});
test('malformed pinned benchmark fails before an invalid weight can affect judgement', (t) => {
  const ctx = fixture(t),
    city = tinyCity();
  city.orders[0].weight_kg = '50';
  ctx.write('instances/tiny.json', city);
  assert.throws(() => loadCity(join(ctx.root, 'instances'), 'tiny'), /base.*order/);
});
test('base inventory binds the filename and rejects damaged or duplicate peers', (t) => {
  const ctx = fixture(t),
    text = JSON.stringify(sample());
  ctx.write('schedules/f001.json', sample('f002'));
  assert.throws(() => checkAgainstBase({ ...ctx, text }), /base schedule/);
  ctx.write('schedules/f001.json', sample('f001'));
  assert.throws(() => checkAgainstBase({ ...ctx, text }), /too similar/);
});
test('gate receipt runs the real schedule CLI and final stage with tamper rejection', (t) => {
  const ctx = fixture(t),
    body = JSON.stringify(sample()),
    path = join(ctx.root, 'gate.json');
  const g = {
    kind: 'add',
    file: 'submission.json',
    item_id: 'f002',
    path: 'schedules/f002.json',
    bytes: Buffer.byteLength(body),
    sha256: createHash('sha256').update(body).digest('hex'),
  };
  writeFileSync(join(ctx.root, g.file), body);
  ctx.write('gate.json', g);
  const args = [
    '--gate',
    path,
    '--out',
    ctx.root,
    '--existing',
    ctx.existing,
    '--specs',
    ctx.specs,
  ];
  const final = () =>
    spawnSync(process.execPath, [
      'tools/desk-check/final.mjs',
      '--verify-gate',
      '--out',
      ctx.root,
      '--stage',
      'schedule',
    ]).status;
  assert.equal(cli(args).status, 0);
  assert.equal(final(), 0);
  ctx.write('gate.json', { ...g, path: 'schedules/f003.json' });
  assert.equal(final(), 1, 'the receipt path must name the accepted slot');
  ctx.write('gate.json', { kind: 'remove', item_id: 'f002', path: 'schedules/f002.json' });
  assert.equal(final(), 1, 'an addition verdict cannot certify a removal');
  for (const change of [
    { sha256: 'a'.repeat(64) },
    { bytes: g.bytes + 1 },
    { file: '../f002.json' },
    { item_id: 'f003' },
    { kind: 'unknown' },
  ]) {
    ctx.write('gate.json', { ...g, ...change });
    assert.equal(cli(args).status, 1);
    assert.equal(final(), 1);
  }
  ctx.write('gate.json', { kind: 'remove', item_id: 'f002', path: 'schedules/f002.json' });
  rmSync(join(ctx.root, g.file));
  assert.equal(cli(args).status, 0);
  assert.equal(final(), 0);
});

test('gate rejects an oversized change list before consulting the repository', (t) => {
  const ctx = fixture(t),
    list = join(ctx.root, 'changes');
  writeFileSync(list, Buffer.alloc(204));
  const run = spawnSync(
    process.execPath,
    [
      'tools/desk-check/gate.mjs',
      '--project',
      'desk/project.json',
      '--repo',
      ctx.root,
      '--out',
      ctx.root,
      '--name-status',
      list,
    ],
    { encoding: 'utf8' },
  );
  assert.equal(run.status, 1);
  assert.match(run.stdout, /too large to verify/);
});
test('complete documented example meets its own pinned item', () => {
  const text = readFileSync('docs/FORMAT.md', 'utf8'),
    piece = JSON.parse(text.match(/\x60{3}json\n([\s\S]*?)\n\x60{3}/)[1]);
  const city = loadCity('instances', piece.instance);
  meetFloor(
    evaluate(piece, city).stats,
    JSON.parse(readFileSync('desk/items/' + piece.id + '.json')).spec,
  );
});
test('maximum-size file, 500 stops, 250 orders, 35 volunteers and 32 full-size peers', (t) => {
  const ctx = fixture(t),
    city = tinyCity(),
    id = (n) => 'f' + String(n).padStart(3, '0');
  // Each pair of donations shares a counter and a pantry. Rearranging
  // 125 such pairs changes both the full-size itinerary and its street legs.
  city.locations = Array.from({ length: 250 }, (_, i) => ({
    x: (i % 125) % 15,
    y: 2 * Math.floor((i % 125) / 15) + Math.floor(i / 125),
  }));
  city.volunteers = Array.from({ length: 35 }, (_, i) => ({
    id: 'v' + String(i + 1).padStart(2, '0'),
    capacity_kg: 15,
    shift_window: [360, 1260],
    home_loc: 0,
  }));
  city.orders = Array.from({ length: 250 }, (_, i) => ({
    id: 'o' + String(i + 1).padStart(3, '0'),
    weight_kg: 3,
    service_min: 1,
    max_transit_min: 10,
    pickup_loc: Math.floor(i / 2),
    dropoff_loc: 125 + Math.floor(i / 2),
    pickup_window: [360, 1260],
    dropoff_window: [360, 1260],
  }));
  ctx.write('instances/tiny.json', city);
  for (let n = 1; n <= 33; n++) {
    const p = sample(id(n)),
      s = { ...spec, max_drive_min: 9000 };
    p.routes = [];
    // Multiplication modulo a prime permutes the 250 non-zero residues.
    const shuffled = Array.from({ length: 250 }, (_, i) => city.orders[(((i + 1) * n) % 251) - 1]);
    for (const [j, v] of city.volunteers.entries()) {
      const stops = [];
      let minute = 360;
      let previous = city.locations[v.home_loc];
      for (let k = j; k < 250; k += 35) {
        const { id: order, pickup_loc, dropoff_loc } = shuffled[k];
        const counter = city.locations[pickup_loc];
        minute += Math.abs(previous.x - counter.x) + Math.abs(previous.y - counter.y);
        stops.push(
          { order, action: 'pickup', arrive_min: minute },
          { order, action: 'dropoff', arrive_min: minute + 2 },
        );
        minute += 3;
        previous = city.locations[dropoff_loc];
      }
      p.routes.push({ volunteer: v.id, stops });
    }
    p.notes = 'Start with ' + shuffled[0].id + ' on volunteer v01.';
    ctx.write('desk/items/' + p.id + '.json', {
      item_id: p.id,
      slot_path: 'schedules/' + p.id + '.json',
      spec: s,
    });
    writeFileSync(
      join(n === 33 ? ctx.root : ctx.existing, p.id + '.json'),
      JSON.stringify(p).padEnd(65536),
    );
  }
  const start = performance.now();
  const r = cli([join(ctx.root, 'f033.json'), '--existing', ctx.existing, '--specs', ctx.specs]);
  const elapsed = performance.now() - start;
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /orders=250\/250/);
  assert.ok(elapsed < 20000);
  t.diagnostic(
    'Maximum-size accepted command, including Node startup: ' + Math.round(elapsed) + ' ms',
  );
  for (let n = 1; n <= 32; n++) {
    const peerPath = join(ctx.existing, id(n) + '.json');
    const peer = JSON.parse(readFileSync(peerPath, 'utf8'));
    peer.routes.at(-1).stops.splice(-2, 2);
    writeFileSync(peerPath, JSON.stringify(peer).padEnd(65536));
  }
  const overlapStart = performance.now();
  const overlap = cli([join(ctx.root, 'f033.json'), '--existing', ctx.existing, '--specs', ctx.specs]);
  const overlapElapsed = performance.now() - overlapStart;
  assert.equal(overlap.status, 0, overlap.stdout);
  assert.ok(overlapElapsed < 20000);
  t.diagnostic('Full byte budget with shared-route comparisons: ' + Math.round(overlapElapsed) + ' ms');
});
test('a broken merged peer on another shift also fails closed', (t) => {
  const ctx = fixture(t),
    other = { ...tinyCity(), id: 'other' };
  ctx.write('instances/other.json', other);
  ctx.write('desk/items/f001.json', {
    item_id: 'f001',
    slot_path: 'schedules/f001.json',
    spec: { ...spec, instance: 'other' },
  });
  const bad = { ...sample('f001'), instance: 'other' };
  bad.routes[0].stops[0].action = 'dropoff';
  ctx.write('schedules/f001.json', bad);
  assert.throws(() => checkAgainstBase({ ...ctx, text: JSON.stringify(sample()) }), /pickup/);
});

// Independent format judge. Build the itinerary's event ledger, then derive
// cargo intervals and quality from paired events instead of simulating a truck.
function independentlyJudge(piece, city, slotId, floor, peers = []) {
  const require = (predicate) => {
    if (!predicate) throw new Error('invalid dispatch');
  };
  const exact = (value, keys) => value !== null && typeof value === 'object' &&
    !Array.isArray(value) && Object.keys(value).sort().join(',') === keys;
  const plain = (value, max) => typeof value === 'string' && value.length > 0 &&
    value.length <= max && /[A-Za-z0-9]/.test(value[0]) && !value.endsWith(' ') &&
    [...value].every((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,()'’%:/-".includes(c));
  const leg = (a, b) => ['x', 'y'].reduce((n, axis) => n +
    Math.abs(city.locations[a][axis] - city.locations[b][axis]), 0);
  require(exact(piece, 'id,instance,notes,routes,title') && piece.id === slotId &&
    piece.instance === city.id && piece.instance === floor.instance &&
    plain(piece.title, 60) && plain(piece.notes, 280) &&
    Array.isArray(piece.routes) && piece.routes.length >= 1 && piece.routes.length <= 35);

  const eventsByOrder = new Map();
  const drivers = new Set();
  const links = new Set();
  let driving = 0;
  let stopCount = 0;
  const itineraries = piece.routes.map((route) => {
    require(exact(route, 'stops,volunteer') && Array.isArray(route.stops) && route.stops.length > 0);
    stopCount += route.stops.length;
    require(stopCount <= 500);
    const driver = city.volunteers.find((v) => v.id === route.volunteer);
    require(driver && !drivers.has(driver.id));
    drivers.add(driver.id);
    const events = route.stops.map((stop, index) => {
      require(exact(stop, 'action,arrive_min,order') &&
        ['pickup', 'dropoff'].includes(stop.action) &&
        Number.isSafeInteger(stop.arrive_min) && stop.arrive_min >= 0 && stop.arrive_min <= 1440);
      const order = city.orders.find((o) => o.id === stop.order);
      require(order);
      const window = order[stop.action + '_window'];
      require(stop.arrive_min <= window[1]);
      const start = Math.max(window[0], stop.arrive_min);
      const event = { driver, index, stop, order, start, end: start + order.service_min,
        location: order[stop.action + '_loc'] };
      const pair = eventsByOrder.get(order.id) ?? {};
      require(!pair[stop.action]);
      pair[stop.action] = event;
      eventsByOrder.set(order.id, pair);
      return event;
    });

    const path = [driver.home_loc, ...events.map((event) => event.location), driver.home_loc];
    const arrivals = [...events.map((event) => event.stop.arrive_min), driver.shift_window[1]];
    const departures = [driver.shift_window[0], ...events.map((event) => event.end)];
    const labels = [null, ...events.map((event) => [event.order.id, event.stop.action]), null];
    const group = [driver.home_loc, driver.capacity_kg, ...driver.shift_window];
    for (let i = 0; i < arrivals.length; i++) {
      const travel = leg(path[i], path[i + 1]);
      require(arrivals[i] - departures[i] >= travel);
      driving += travel;
      links.add(JSON.stringify([group, labels[i], labels[i + 1]]));
    }
    return events;
  });

  let kg = 0;
  let slack = 1440;
  for (const { pickup, dropoff } of eventsByOrder.values()) {
    require(pickup && dropoff && pickup.driver === dropoff.driver && pickup.index < dropoff.index);
    const spare = pickup.order.max_transit_min + pickup.end - dropoff.start;
    require(spare >= 0);
    slack = Math.min(slack, spare);
    kg += pickup.order.weight_kg;
  }

  const statements = new Set();
  let pooled = 0;
  for (const events of itineraries) {
    const volunteer = events[0].driver.id;
    statements.add(`start with ${events[0].order.id} on volunteer ${volunteer}`);
    statements.add(`finish with ${events.at(-1).order.id} on volunteer ${volunteer}`);
    for (const event of events) {
      const aboard = [...eventsByOrder.values()].filter(({ pickup, dropoff }) =>
        pickup.driver === event.driver && pickup.index <= event.index && event.index < dropoff.index);
      require(aboard.reduce((total, { pickup }) => total + pickup.order.weight_kg, 0) <=
        event.driver.capacity_kg);
      if (event.stop.action === 'pickup' && aboard.length > 1) {
        pooled++;
        for (const { pickup } of aboard)
          if (pickup !== event)
            statements.add(`pool order ${event.order.id} with ${pickup.order.id} on volunteer ${volunteer}`);
      }
    }
  }

  const stats = { instance: city.id, kg, completed: eventsByOrder.size, drive: driving, pooled, slack,
    volunteers: drivers.size, available: city.orders.length };
  require(kg >= floor.min_rescued_kg && stats.completed >= floor.min_orders &&
    driving <= floor.max_drive_min && drivers.size >= floor.min_volunteers &&
    pooled >= floor.min_pooled && slack >= floor.min_slack);
  const departures = itineraries.map(([e]) => e.stop.arrive_min - leg(e.driver.home_loc, e.location));
  const depotDelivery = [...eventsByOrder.values()].some(({ pickup, dropoff }) =>
    leg(pickup.location, dropoff.location) > 0 && leg(dropoff.location, dropoff.driver.home_loc) === 0);
  if (depotDelivery) statements.add('delivery at the depot');
  if (new Set(departures).size > 1) statements.add('stagger departures between drivers');
  const seedStatement = {
    f001: 'pool order o011 with o016 on volunteer v01',
    f002: 'pool order o001 with o041 on volunteer v01',
    f003: 'stagger departures between drivers',
  }[slotId];
  const originalNote = seedStatement && JSON.parse(readFileSync('schedules/' + slotId + '.json')).notes;
  const statement = piece.notes === originalNote ? seedStatement :
    piece.notes.toLowerCase().replace(/ +/g, ' ').replace(/\.$/, '');
  require(statements.has(statement));

  // Expand repeated street trips into individually numbered entries. Plain set
  // distance on these entries independently checks the evaluator's bag counts.
  const streetLegs = new Set();
  const numbered = new Map();
  for (const events of itineraries) {
    const home = events[0].driver.home_loc;
    const tour = [home, ...events.map((e) => e.location), home];
    let aboard = 0;
    for (let i = 1; i < tour.length; i++) {
      if (i > 1) aboard += events[i - 2].stop.action === 'pickup' ? 1 : -1;
      if (!leg(tour[i - 1], tour[i])) continue;
      const key = tour.slice(i - 1, i + 1).map((idx) => {
        const { x, y } = city.locations[idx];
        return x + ',' + y;
      }).join('>') + (aboard ? '/loaded' : '/empty');
      const visit = 1 + (numbered.get(key) ?? 0);
      numbered.set(key, visit);
      streetLegs.add(key + '#' + visit);
    }
  }
  for (const peer of peers.filter((p) => p.instance === city.id)) {
    const union = new Set([...links, ...peer.links]);
    const changed = [...union].filter((link) => links.has(link) !== peer.links.has(link)).length;
    const minimum = Math.max(floor.min_distance_pct, peer.pct);
    require(changed > 0 && changed * 100 >= union.size * minimum);
    const streets = new Set([...streetLegs, ...peer.streetLegs]);
    const differentStreets = [...streets].filter((key) => streetLegs.has(key) !== peer.streetLegs.has(key)).length;
    require(differentStreets > 0 && differentStreets * 100 >= streets.size * minimum);
    const candidateOrders = [...eventsByOrder.keys()];
    const shared = candidateOrders.filter((id) => peer.orderIds.includes(id));
    const total = candidateOrders.length + peer.orderIds.length - shared.length;
    const seedIds = ['f001', 'f002', 'f003'];
    const trimmedSeed = (seedIds.includes(piece.id) && total === candidateOrders.length) ||
      (seedIds.includes(peer.id) && total === peer.orderIds.length);
    if (trimmedSeed || (total - shared.length) * 100 < total * minimum) {
      const dispatch = (runs) => runs.map((events) => {
        const kept = events.filter((event) => shared.includes(event.order.id));
        if (!kept.length) return '';
        const { home_loc, capacity_kg, shift_window } = kept[0].driver;
        return JSON.stringify([home_loc, capacity_kg, shift_window,
          kept.map((event) => [event.stop.action, event.order.id])]);
      }).filter(Boolean).sort().join('\n');
      require(dispatch(itineraries) !== dispatch(peer.itineraries));
    }
  }
  return { id: piece.id, stats, links, streetLegs, itineraries, orderIds: [...eventsByOrder.keys()],
    instance: city.id, pct: floor.min_distance_pct };
}

function boundaryDispatch(seed) {
  const city = tinyCity();
  const dx = 1 + seed % 9;
  const dy = 1 + Math.floor(seed / 9) % 9;
  const service = 1 + seed % 5;
  const wait = seed % 6;
  city.locations[1] = { x: dx, y: 0 };
  city.locations[2] = { x: dx, y: dy };
  const piece = sample('f004');
  piece.title = 'A' + 'a'.repeat(seed % 60);
  piece.notes = piece.notes.replace(' ', ' '.repeat(1 + seed % (281 - piece.notes.length)));
  const shiftStart = 361;
  const a = shiftStart + dx;
  const b = a + service;
  const c = b + service + dy;
  const d = c + wait + service;
  const [one, two] = city.orders;
  one.weight_kg = 1 + seed % 43;
  two.weight_kg = 1 + seed % 23;
  one.service_min = two.service_min = service;
  one.pickup_window = [a, a];
  two.pickup_window = [b, b];
  one.dropoff_window = [c + wait, c + wait];
  two.dropoff_window = [d, d];
  one.max_transit_min = c + wait - (a + service) + seed % 8;
  two.max_transit_min = d - (b + service) + (seed + 3) % 8;
  city.volunteers[0].capacity_kg = city.volunteers[1].capacity_kg = one.weight_kg + two.weight_kg;
  for (const v of city.volunteers) v.shift_window = [shiftStart, d + service + dx + dy];
  piece.routes[0].stops.forEach((stop, index) => { stop.arrive_min = [a, b, c, d][index]; });
  const floor = { ...spec, min_rescued_kg: one.weight_kg + two.weight_kg, min_orders: 2,
    min_volunteers: 1, min_pooled: 1, max_drive_min: 2 * (dx + dy),
    min_slack: Math.min(seed % 8, (seed + 3) % 8), min_distance_pct: 12 };
  return { city, piece, floor };
}

test('independent event ledger agrees with the full checker on 768 generated cases', (t) => {
  const ctx = fixture(t);
  const peerPath = 'schedules/f005.json';
  const item = (id, floor) => ({ item_id: id, slot_path: 'schedules/' + id + '.json', spec: floor });
  const scenarios = [
    ['inclusive bounds', () => {}],
    ['earlier arrival still waits for opening', ({ piece, city }) => {
      city.volunteers[0].shift_window[0]--;
      piece.routes[0].stops[0].arrive_min--;
    }],
    ['capacity short by one', ({ city }) => { city.volunteers[0].capacity_kg--; }],
    ['late by one', ({ piece }) => { piece.routes[0].stops[0].arrive_min++; }],
    ['home one minute too late', ({ city }) => { city.volunteers[0].shift_window[1]--; }],
    ['transit or slack short by one', ({ city }) => { city.orders[0].max_transit_min--; city.orders[1].max_transit_min--; }],
    ['one fewer kg than required', ({ floor }) => { floor.min_rescued_kg++; }],
    ['drive cap short by one', ({ floor }) => { floor.max_drive_min--; }],
    ['another completed order required', ({ floor }) => { floor.min_orders++; }],
    ['another volunteer required', ({ floor }) => { floor.min_volunteers++; }],
    ['another pooled pickup required', ({ floor }) => { floor.min_pooled++; }],
    ['equivalent volunteer and cosmetic edits', ({ piece, floor }, addPeer) => {
      const peer = { ...structuredClone(piece), id: 'f005', title: 'Other name', notes: 'Pool order o002 with o001 on volunteer v02.' };
      peer.routes[0].volunteer = 'v02';
      addPeer(peer, floor);
    }],
  ];
  const counts = { accepted: 0, rejected: 0 };
  for (let seed = 0; seed < 64; seed++) {
    for (const [label, mutate] of scenarios) {
      const data = boundaryDispatch(seed);
      const { piece, city, floor } = data;
      const peers = [];
      rmSync(join(ctx.root, peerPath), { force: true });
      mutate(data, (peer, peerFloor) => {
        peers.push(independentlyJudge(peer, city, peer.id, peerFloor));
        ctx.write(peerPath, peer);
        ctx.write('desk/items/f005.json', item('f005', peerFloor));
      });
      ctx.write('instances/tiny.json', city);
      ctx.write('desk/items/f004.json', item('f004', floor));
      const outcome = (judge) => {
        try { return { stats: judge().stats }; }
        catch (error) { return { reason: error.message }; }
      };
      const expected = outcome(() => independentlyJudge(piece, city, 'f004', floor, peers));
      const actual = outcome(() => checkAgainstBase({ ...ctx, itemId: 'f004', text: JSON.stringify(piece) }));
      const description = 'seed ' + seed + ', ' + label + ' (' + (actual.reason ?? 'accepted') + ')';
      assert.equal(Boolean(actual.stats), Boolean(expected.stats), description);
      if (expected.stats) {
        assert.deepEqual(actual.stats, expected.stats, description);
        counts.accepted++;
      } else counts.rejected++;
    }
  }
  assert.deepEqual(counts, { accepted: 128, rejected: 640 });
  t.diagnostic('768 comparisons: 128 accepted with matching metrics and 640 rejected');
});

test('the public CLI entry points reject reserved seed IDs', () => {
  for (const checker of ['local', 'schedule']) {
    const result = spawnSync(process.execPath, [
      'tools/desk-check/' + checker + '.mjs', 'schedules/f001.json',
    ], { encoding: 'utf8', timeout: 20000 });
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stdout, /reserved/);
  }
});

test('invalid CLI options and unwritable verdict paths get a one-line rejection', (t) => {
  const ctx = fixture(t);
  const candidate = join(ctx.root, 'f004.json');
  ctx.write('f004.json', sample('f004'));
  for (const args of [
    ['--bad-option'],
    [candidate, '--existing', ctx.existing, '--specs', ctx.specs, '--out', candidate],
  ]) {
    const result = cli(args);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /^REJECTED: [^\n]+\n$/);
    assert.equal(result.stderr, '');
  }
});

test('non-string volunteer IDs receive a format rejection without coercion', () => {
  const piece = sample();
  piece.routes[0].volunteer = { toString: null };
  assert.throws(() => evaluate(piece, tinyCity()), /known volunteer/);
});

test('pinned item targets reject nondecimal and signed number spellings', (t) => {
  const ctx = fixture(t);
  const path = join(ctx.specs, 'f004.json');
  const raw = readFileSync(path, 'utf8');
  for (const token of ['1.0', '1e0', '-0']) {
    writeFileSync(path, raw.replace('"min_rescued_kg":1', '"min_rescued_kg":' + token));
    assert.throws(() => loadSpec(ctx.specs, 'f004'), /unsigned decimal integer/);
  }
});

test('malformed, enormous and deeply nested candidates stay within the CLI time budget', (t) => {
  const ctx = fixture(t);
  const candidate = join(ctx.root, 'f004.json');
  const args = [candidate, '--existing', ctx.existing, '--specs', ctx.specs];
  const body = JSON.stringify(sample('f004')).replace('"Market pair"', '"Bakery’s dispatch"');
  const cases = [
    ['1 GiB sparse file', '', /too large/],
    ['32,768 nested arrays', '['.repeat(32768) + ']'.repeat(32768), /nesting/],
    ['65,536-byte unterminated string', '"' + 'x'.repeat(65535), /unterminated/],
    ['65,536-byte oversized numeric token', '1'.repeat(65536), /trailing/],
    ['UTF-8 encoded surrogate', Buffer.from([0xed, 0xa0, 0x80]), /UTF-8/],
    ['UTF-8 overlong NUL', Buffer.from([0xc0, 0x80]), /UTF-8/],
    ['UTF-8 truncation', Buffer.from([0xe2, 0x80]), /UTF-8/],
    ['escaped duplicate key', body.replace('"id":', '"\\u0069d":"f004","id":'), /duplicate/],
    ['escaped inherited key', '{ "constr\\u0075ctor":0 }', /forbidden/],
    ['trailing comma', body.slice(0, -1) + ',}', /expected/],
    ['comment', body + ' /* extra */', /trailing/],
    ['signed zero', body.replace('362', '-0'), /unsigned/],
    ['leading zero', body.replace('362', '0362'), /, or/],
    ['out-of-range integer', body.replace('362', '9007199254740993'), /0 to 1440/],
    ['exact UTF-8 byte limit', body + ' '.repeat(65536 - Buffer.byteLength(body)), null],
    ['first byte over limit', body + ' '.repeat(65537 - Buffer.byteLength(body)), /too large/],
  ];
  let worst = 0;
  for (const [name, bytes, expectedError] of cases) {
    writeFileSync(candidate, bytes);
    if (name === '1 GiB sparse file') truncateSync(candidate, 1024 ** 3);
    const start = performance.now();
    const result = cli(args);
    worst = Math.max(worst, performance.now() - start);
    assert.equal(result.error, undefined, name);
    assert.equal(result.signal, null, name);
    assert.equal(result.status, expectedError ? 1 : 0, name + ' ' + result.stdout);
    if (expectedError) assert.match(result.stdout, expectedError, name);
    assert.equal(result.stderr, '', name);
  }
  t.diagnostic('Slowest malformed or byte-boundary CLI case, including startup: ' + Math.round(worst) + ' ms');
});

test('text length, allowed punctuation, and stop-time endpoints match the format', () => {
  const piece = sample();
  piece.title = '1.,()\'’%:/-' + 'W'.repeat(49);
  piece.notes = 'A' + '’'.repeat(279);
  assert.equal(piece.title.length, 60);
  assert.doesNotThrow(() => evaluate(piece, tinyCity()));
  for (const [field, bad] of [
    ['title', piece.title + 'w'], ['notes', piece.notes + 'w'],
    ['title', ' Special'], ['title', '-Interesting'], ['notes', 'Text '],
    ['notes', 'Line\tbreak'], ['notes', 'A👋'], ['notes', 'A\u00a0B'],
  ]) {
    assert.throws(() => evaluate({ ...piece, [field]: bad }, tinyCity()), /plain/);
  }
  for (const [minute, reason] of [
    [-1, /0 to 1440/], [0, /earliest reachable/], [1440, /window closes/], [1441, /0 to 1440/],
  ]) {
    piece.routes[0].stops[0].arrive_min = minute;
    assert.throws(() => evaluate(piece, tinyCity()), reason);
  }
});

test('distinct volunteer work passes at exactly the higher peer floor', (t) => {
  const ctx = fixture(t);
  const city = tinyCity();
  const run = (id, volunteer) => ({ volunteer, stops: [
    { order: id, action: 'pickup', arrive_min: 362 },
    { order: id, action: 'dropoff', arrive_min: 365 },
  ] });
  const notes = 'Start with o001 on volunteer v01.';
  const first = { ...sample('f004'), notes, routes: [run('o001', 'v01')] };
  const second = { ...sample('f005'), notes, routes: [...first.routes, run('o002', 'v02')] };
  const attempt = (candidate, percent, peer, peerPercent) => {
    const floor = { ...spec, min_distance_pct: percent };
    const peerFloor = { ...spec, min_distance_pct: peerPercent };
    ctx.write('desk/items/' + candidate.id + '.json', {
      item_id: candidate.id, slot_path: 'schedules/' + candidate.id + '.json', spec: floor,
    });
    ctx.write('desk/items/' + peer.id + '.json', {
      item_id: peer.id, slot_path: 'schedules/' + peer.id + '.json', spec: peerFloor,
    });
    rmSync(join(ctx.existing, candidate.id + '.json'), { force: true });
    ctx.write('schedules/' + peer.id + '.json', peer);
    const check = () => checkAgainstBase({ ...ctx, text: JSON.stringify(candidate), itemId: candidate.id });
    if (Math.max(percent, peerPercent) === 50) {
      const honest = independentlyJudge(candidate, city, candidate.id, floor,
        [independentlyJudge(peer, city, peer.id, peerFloor)]);
      assert.deepEqual(check().stats, honest.stats);
    } else {
      assert.throws(check, /3 of 6 route links differ; need 51 percent/);
    }
  };
  attempt(first, 1, second, 50);
  attempt(first, 1, second, 51);
  attempt(second, 50, first, 1);
  attempt(second, 51, first, 1);
});
