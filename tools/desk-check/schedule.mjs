import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { decodeUtf8, finish, readBoundedFile, readBaseJson, readSeedIds } from './lib/common.mjs';
import { parseStrictJson } from './lib/strict-json.mjs';
import { itineraries } from '../../src/replay.js';
import { routeExplanation } from '../../src/route-explanation.js';
import { travel } from '../../src/routing.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const validId = (id) =>
  typeof id === 'string' && /^f(?:00[1-9]|0[12][0-9]|03[0-3]|10[1-9]|1[1-9][0-9]|2[0-9]{2}|300)$/.test(id) && id.length === 4;
const fail = (reason) => {
  throw new Error(reason);
};
const MAX_BYTES = 65536;
const readScheduleBytes = (path) => readBoundedFile(path, MAX_BYTES, { nonExecutable: true });
function decodeSchedule(bytes) {
  const decoded = decodeUtf8(bytes);
  if (decoded.reason) fail(decoded.reason);
  return decoded.text;
}
function parseData(text, maxDepth = 5) {
  if (typeof text !== 'string' || text.length > MAX_BYTES || Buffer.byteLength(text) > MAX_BYTES)
    fail('too large to verify: maximum 65536 bytes');
  return parseStrictJson(text, { maxDepth, maxLength: MAX_BYTES, integerLiterals: true });
}
function fields(object, keys, context) {
  if (
    !object ||
    typeof object !== 'object' ||
    Array.isArray(object) ||
    Object.keys(object).length !== keys.length ||
    !keys.every((k) => Object.hasOwn(object, k))
  )
    fail(context + ' requires exactly ' + keys.join(', '));
}
const plain = (str, max) =>
  typeof str === 'string' &&
  str.length >= 1 &&
  str.length <= max &&
  /^[A-Za-z0-9][A-Za-z0-9 .,()'’%:/-]*$/.exec(str)?.[0] === str &&
  str.trim() === str;
export function evaluate(piece, city, returnHome = true) {
  fields(piece, ['id', 'title', 'notes', 'instance', 'routes'], 'schedule');
  if (!validId(piece.id)) fail('use a registered slot id');
  if (!plain(piece.title, 60) || !plain(piece.notes, 280))
    fail('use a plain title (1 to 60 characters) and notes (1 to 280)');
  if (piece.instance !== city.id) fail('instance must be ' + city.id);
  if (!Array.isArray(piece.routes) || !piece.routes.length) fail('supply at least one volunteer route in routes');
  if (piece.routes.length > 35) fail('too large to verify: at most 35 volunteer routes');
  if (city.orders.length > 250 || city.volunteers.length > 35 || city.locations.length > 250)
    fail('base shift too large to verify');
  const orders = new Map(city.orders.map((o) => [o.id, o])),
    volunteers = new Map(city.volunteers.map((v) => [v.id, v]));
  const used = new Set(),
    picked = new Set(),
    edges = new Set(),
    chains = [];
  const drivenLegs = new Map();
  const departures = new Set();
  const chainByOrder = new Map();
  let legCount = 0;
  let deliversToDepot = false;
  function recordLeg(from, to, loaded) {
    const a = city.locations[from], b = city.locations[to];
    if (a.x === b.x && a.y === b.y) return;
    const key = [a.x, a.y, b.x, b.y, loaded].join(',');
    drivenLegs.set(key, (drivenLegs.get(key) ?? 0) + 1);
    legCount++;
  }
  let completed = 0,
    kg = 0,
    drive = 0,
    pooled = 0,
    slack = 1440,
    stops = 0;
  for (const route of piece.routes) {
    fields(route, ['volunteer', 'stops'], 'route');
    const v = volunteers.get(route.volunteer);
    if (!v || used.has(v.id))
      fail('use each known volunteer at most once');
    used.add(v.id);
    if (!Array.isArray(route.stops) || !route.stops.length || (stops += route.stops.length) > 500)
      fail('too large to verify or empty route: use 1 to 500 stops in total');
    const onboard = new Map(),
      vehicleClass = [v.home_loc, v.capacity_kg, ...v.shift_window].join('/');
    const chain = { vehicleClass, stops: route.stops };
    let time = v.shift_window[0],
      loc = v.home_loc,
      load = 0,
      prior = 'home';
    for (const stop of route.stops) {
      fields(stop, ['order', 'action', 'arrive_min'], 'stop');
      const o = orders.get(stop.order),
        pickup = stop.action === 'pickup';
      if (!o) fail('use a known order in ' + v.id);
      if (!pickup && stop.action !== 'dropoff') fail(o.id + ' action must be pickup or dropoff');
      if (pickup && picked.has(o.id)) fail(o.id + ' has a repeated pickup');
      if (!pickup && !onboard.has(o.id))
        fail(o.id + ' needs a pickup on this volunteer before delivery');
      const tag = o.id + (pickup ? 'P' : 'D'),
        next = pickup ? o.pickup_loc : o.dropoff_loc,
        win = pickup ? o.pickup_window : o.dropoff_window;
      edges.add([vehicleClass, prior, tag].join('|'));
      prior = tag;
      const leg = travel(city, loc, next),
        arrival = stop.arrive_min;
      if (!Number.isSafeInteger(arrival) || arrival < 0 || arrival > 1440)
        fail(o.id + ' arrive_min must be an integer from 0 to 1440');
      if (arrival < time + leg)
        fail(o.id + ' arrives at ' + arrival + '; earliest reachable minute is ' + (time + leg));
      if (arrival > win[1])
        fail(o.id + ' arrives ' + (arrival - win[1]) + ' min after its window closes');
      const start = Math.max(arrival, win[0]);
      if (stop === route.stops[0]) departures.add(arrival - leg);
      recordLeg(loc, next, load > 0);
      time = start + o.service_min;
      drive += leg;
      loc = next;
      if (pickup) {
        if (onboard.size) pooled++;
        onboard.set(o.id, time);
        picked.add(o.id);
        chainByOrder.set(o.id, chain);
        load += o.weight_kg;
        if (load > v.capacity_kg)
          fail(v.id + ' load ' + load + ' kg exceeds capacity ' + v.capacity_kg);
      } else {
        if (travel(city, next, v.home_loc) === 0 && travel(city, o.pickup_loc, next) > 0)
          deliversToDepot = true;
        const margin = o.max_transit_min - (start - onboard.get(o.id));
        if (margin < 0) fail(o.id + ' exceeds its transit limit by ' + -margin + ' min');
        slack = Math.min(slack, margin);
        onboard.delete(o.id);
        load -= o.weight_kg;
        kg += o.weight_kg;
        completed++;
      }
    }
    if (onboard.size || load !== 0)
      fail(v.id + ' must deliver every pickup before ending the route');
    edges.add([vehicleClass, prior, 'home'].join('|'));
    const back = returnHome ? travel(city, loc, v.home_loc) : 0;
    if (time + back > v.shift_window[1])
      fail(v.id + ' finishes ' + (time + back - v.shift_window[1]) + ' min after shift end');
    drive += back;
    if (returnHome) recordLeg(loc, v.home_loc, false);
    chains.push(chain);
  }
  return {
    stats: {
      kg,
      completed,
      drive,
      pooled,
      slack,
      volunteers: used.size,
      available: city.orders.length,
      instance: city.id,
    },
    edges,
    drivenLegs,
    legCount,
    departures,
    deliversToDepot,
    chains,
    chainByOrder,
    orders: picked,
    city,
    returnHome,
  };
}
export const limits = [
  ['min_rescued_kg', 'kg', 'rescued kg'],
  ['min_orders', 'completed', 'completed orders'],
  ['max_drive_min', 'drive', 'driving minutes'],
  ['min_volunteers', 'volunteers', 'active volunteers'],
  ['min_pooled', 'pooled', 'pickups while carrying another order'],
  ['min_slack', 'slack', 'minutes of cold-chain slack'],
];
export function meetFloor(stats, spec) {
  for (const [key, metric, label] of limits) {
    const min = key.startsWith('min'),
      n = spec[key];
    if (!Number.isSafeInteger(n) || n < 0) fail('invalid base spec: ' + key);
    if (min ? stats[metric] < n : stats[metric] > n)
      fail(
        stats[metric] + ' ' + label + ', this slot needs ' + (min ? 'at least ' : 'at most ') + n,
      );
  }
}
export function compareEdges(a, b, percent, id) {
  let common = 0;
  for (const edge of a) if (b.has(edge)) common++;
  const union = a.size + b.size - common,
    diff = union - common;
  if (diff * 100 < percent * union || diff === 0)
    fail(
      'too similar to schedules/' +
        id +
        '.json: ' +
        diff +
        ' of ' +
        union +
        ' route links differ; need ' +
        percent +
        ' percent',
    );
}

function stopCoord(stop, orders, locations) {
  const o = orders.get(stop.order);
  const loc = locations[stop.action === 'pickup' ? o.pickup_loc : o.dropoff_loc];
  return loc.x + ',' + loc.y;
}

// Collapse consecutive shared stops at the exact same coordinates so zero-travel
// co-located swaps cannot disguise identical physical routes.
function canonicalSharedVisits(stops, orders, locations) {
  const visits = [];
  let coord = null;
  let tags = [];
  for (const stop of stops) {
    const nextCoord = stopCoord(stop, orders, locations);
    const tag = stop.order + (stop.action === 'pickup' ? 'P' : 'D');
    if (nextCoord === coord) {
      tags.push(tag);
    } else {
      if (tags.length) visits.push(coord + ':' + tags.sort().join(','));
      coord = nextCoord;
      tags = [tag];
    }
  }
  if (tags.length) visits.push(coord + ':' + tags.sort().join(','));
  return visits;
}

function projectedDrivenLegs(entry, shared, orders) {
  const locations = entry.city.locations;
  const legs = new Map();
  let count = 0;
  function addLeg(from, to, loaded) {
    const a = locations[from], b = locations[to];
    if (a.x === b.x && a.y === b.y) return;
    const key = [a.x, a.y, b.x, b.y, loaded].join(',');
    legs.set(key, (legs.get(key) ?? 0) + 1);
    count++;
  }
  for (const chain of entry.chains) {
    const kept = chain.stops.filter((stop) => shared.has(stop.order));
    if (!kept.length) continue;
    const homeLoc = Number(chain.vehicleClass.split('/')[0]);
    let loc = homeLoc;
    let onboard = 0;
    for (const stop of kept) {
      const o = orders.get(stop.order);
      const next = stop.action === 'pickup' ? o.pickup_loc : o.dropoff_loc;
      addLeg(loc, next, onboard > 0);
      loc = next;
      onboard += stop.action === 'pickup' ? 1 : -1;
    }
    if (entry.returnHome) addLeg(loc, homeLoc, false);
  }
  return { legs, count };
}

function compareSharedOrders(a, b, percent, seedIds) {
  const shared = new Set([...a.orders].filter((order) => b.orders.has(order)));
  const union = a.orders.size + b.orders.size - shared.size;
  const different = union - shared.size;
  const trimmedSeed = (a.orders.size === union && seedIds.includes(a.id)) ||
    (b.orders.size === union && seedIds.includes(b.id));
  if (different === 0 || (!trimmedSeed && different * 100 >= percent * union)) return;

  const orders = new Map(a.city.orders.map((o) => [o.id, o]));
  const locations = a.city.locations;

  // Inserting or removing a stop can replace several links without changing
  // any of the shared donations' assignments or relative physical visit order.
  let sameVisits = true;
  for (const chain of a.chains) {
    const first = chain.stops.find((stop) => shared.has(stop.order));
    if (!first) continue;
    const peer = b.chainByOrder.get(first.order);
    if (chain.vehicleClass !== peer.vehicleClass) {
      sameVisits = false;
      break;
    }
    const left = canonicalSharedVisits(chain.stops.filter((stop) => shared.has(stop.order)), orders, locations);
    const right = canonicalSharedVisits(peer.stops.filter((stop) => shared.has(stop.order)), orders, locations);
    if (left.length !== right.length || left.some((visit, i) => visit !== right[i])) {
      sameVisits = false;
      break;
    }
  }
  if (sameVisits) {
    const reason = trimmedSeed ? 'after trimming a creator seed' : 'and too few orders differ';
    fail('too similar to schedules/' + b.id + '.json: shared orders follow the same routes ' + reason);
  }
  if (shared.size > 0) {
    const la = projectedDrivenLegs(a, shared, orders);
    const lb = projectedDrivenLegs(b, shared, orders);
    let common = 0;
    for (const [leg, count] of la.legs) common += Math.min(count, lb.legs.get(leg) ?? 0);
    const legUnion = la.count + lb.count - common;
    const diff = legUnion - common;
    if (legUnion > 0 && (diff === 0 || diff * 100 < percent * legUnion))
      fail(`too similar to schedules/${b.id}.json: ${diff} of ${legUnion} shared-order driven legs differ; need ${percent} percent`);
  }
}

function compareSchedules(a, b, percent, seedIds) {
  compareEdges(a.edges, b.edges, percent, b.id);
  compareSharedOrders(a, b, percent, seedIds);
  // Multiple crews or return trips can legitimately repeat the same street leg.
  let common = 0;
  for (const [leg, count] of a.drivenLegs)
    common += Math.min(count, b.drivenLegs.get(leg) ?? 0);
  const union = a.legCount + b.legCount - common;
  const diff = union - common;
  if (diff === 0 || diff * 100 < percent * union)
    fail(`too similar to schedules/${b.id}.json: ${diff} of ${union} driven legs differ; need ${percent} percent`);
}

function assessSchedule(piece, city, spec) {
  const result = evaluate(piece, city, spec.return_home);
  meetFloor(result.stats, spec);
  const explanation = routeExplanation(piece.notes, itineraries(city, piece), city, piece.id);
  return { ...result, explanation };
}

export function loadSpec(dir, id) {
  if (!validId(id)) fail('invalid item id');
  const item = readBaseJson(join(dir, id + '.json'));
  if (item.slot_path !== 'schedules/' + id + '.json' || item.item_id !== id)
    fail('base item path or id mismatch');
  const s = item.spec;
  fields(
    s,
    ['instance', 'tier', 'return_home', 'min_distance_pct', ...limits.map(([key]) => key)],
    'base spec',
  );
  for (const [key] of limits)
    if (!Number.isSafeInteger(s[key]) || s[key] < 0) fail('invalid base spec ' + key);
  if (
    !s ||
    typeof s.instance !== 'string' ||
    !/^[a-z]+(?:-[a-z]+)*$/.test(s.instance) ||
    s.instance.length > 50 ||
    s.return_home !== true ||
    !['starter', 'standard', 'showcase'].includes(s.tier) ||
    !Number.isInteger(s.min_distance_pct) ||
    s.min_distance_pct < 1 ||
    s.min_distance_pct > 100
  )
    fail('invalid base item spec');
  return s;
}
export function loadCity(dir, name) {
  const text = decodeSchedule(readBoundedFile(join(dir, name + '.json'), 512000));
  const city = parseStrictJson(text, { maxDepth: 6, maxLength: 512000, integerLiterals: true });
  const integer = (n, lo, hi) => Number.isSafeInteger(n) && n >= lo && n <= hi;
  const window = (w) =>
    Array.isArray(w) && w.length === 2 && integer(w[0], 360, 1260) && integer(w[1], w[0], 1260);
  if (
    city.id !== name ||
    !Array.isArray(city.locations) ||
    !integer(city.locations.length, 1, 250) ||
    !Array.isArray(city.volunteers) ||
    !integer(city.volunteers.length, 1, 35) ||
    !Array.isArray(city.orders) ||
    !integer(city.orders.length, 1, 250)
  )
    fail('invalid base instance dimensions or id');
  const loc = (n) => integer(n, 0, city.locations.length - 1);
  for (const l of city.locations)
    if (!integer(l.x, 0, 1000) || !integer(l.y, 0, 1000)) fail('invalid base location coordinates');
  const ids = new Set();
  for (const v of city.volunteers) {
    if (
      typeof v.id !== 'string' ||
      !/^v[0-9]{2}$/.test(v.id) ||
      ids.has(v.id) ||
      !loc(v.home_loc) ||
      !integer(v.capacity_kg, 1, 10000) ||
      !window(v.shift_window)
    )
      fail('invalid base volunteer');
    ids.add(v.id);
  }
  for (const o of city.orders) {
    if (
      typeof o.id !== 'string' ||
      !/^o[0-9]{3}$/.test(o.id) ||
      ids.has(o.id) ||
      !loc(o.pickup_loc) ||
      !loc(o.dropoff_loc) ||
      !integer(o.weight_kg, 1, 10000) ||
      !integer(o.service_min, 1, 1440) ||
      !integer(o.max_transit_min, 1, 1440) ||
      !window(o.pickup_window) ||
      !window(o.dropoff_window)
    )
      fail('invalid base order');
    ids.add(o.id);
  }
  return city;
}
export function checkAgainstBase({
  text,
  itemId,
  existing,
  specs,
  skipId,
  instances = resolve(specs, '../../instances'),
}) {
  const legacy = readBaseJson(resolve(specs, '../legacy.json'));
  if (!Array.isArray(legacy) || legacy.length)
    fail('base legacy list must be empty for this project');
  const spec = loadSpec(specs, itemId),
    city = loadCity(instances, spec.instance);
  const piece = parseData(text);
  if (piece?.id !== itemId) fail('id must match ' + itemId);
  const result = assessSchedule(piece, city, spec);
  if (!statSync(existing).isDirectory()) fail('missing base schedule directory');
  const cities = new Map([[city.id, city]]);
  const seedIds = readSeedIds(join(ROOT, 'desk/kit.json'));
  const byInstance = new Map([[city.id, [{ ...result, id: itemId, pct: spec.min_distance_pct }]]]);
  // Fixed slot set bounds all peer reads, including in a fully occupied book.
  for (let i = 1; i <= 300; i++) {
    if (i > 33 && i < 101) continue;
    const id = 'f' + String(i).padStart(3, '0');
    if (id === skipId) continue;
    let bytes;
    try {
      bytes = readScheduleBytes(join(existing, id + '.json'));
    } catch (e) {
      if (e.code === 'ENOENT') continue;
      throw e;
    }
    const peer = parseData(decodeSchedule(bytes)),
      peerSpec = loadSpec(specs, id);
    if (peer.id !== id || peer.instance !== peerSpec.instance) fail('invalid base schedule ' + id);
    if (!cities.has(peer.instance)) cities.set(peer.instance, loadCity(instances, peer.instance));
    const other = assessSchedule(peer, cities.get(peer.instance), peerSpec);
    const group = byInstance.get(peer.instance) ?? [];
    const entry = { ...other, id, pct: peerSpec.min_distance_pct };
    // The incoming peer is named in any diagnostic, including against the candidate.
    for (const previous of group)
      compareSchedules(previous, entry, Math.max(previous.pct, entry.pct), seedIds);
    group.push(entry);
    byInstance.set(peer.instance, group);
  }
  return { ...result, piece };
}
export function statsSummary(id, s) {
  return (
    id +
    ' (instance=' +
    s.instance +
    ', rescued=' +
    s.kg +
    'kg, orders=' +
    s.completed +
    '/' +
    s.available +
    ', drive=' +
    s.drive +
    'min)'
  );
}

function main() {
  let out;
  let itemId;
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: Object.fromEntries(
        ['gate', 'out', 'id', 'existing', 'specs'].map((name) => [name, { type: 'string' }]),
      ),
    });
    out = values.out ? resolve(values.out) : null;
    let file;
    let metadata;
    let skipId;
    if (values.gate) {
      if (!out || positionals.length || values.id)
        fail('use --gate and --out without a positional file or --id');
      metadata = parseData(decodeSchedule(readScheduleBytes(values.gate)), 4);
      itemId = metadata?.item_id;
      if (!validId(itemId) || metadata.path !== `schedules/${itemId}.json`)
        fail('gate.json needs a valid matching item id and slot path');
      if (metadata.kind === 'remove') {
        // The gate verified desk identity and the deletion. No contribution is read.
        return finish(out, {
          stage: 'schedule',
          kind: 'remove',
          accepted: true,
          item_id: itemId,
          summary: `removal of schedules/${itemId}.json by the desk`,
        });
      }
      if (metadata.kind !== 'add') fail('gate.json has an unknown kind');
      if (metadata.file !== 'submission.json')
        fail('gate.json must name the fixed submission.json file');
      if (!values.existing || !values.specs)
        fail('CI needs --existing and --specs from the base checkout');
      file = join(dirname(values.gate), 'submission.json');
    } else {
      if (positionals.length !== 1) {
        console.log(
          'usage: node tools/desk-check/schedule.mjs <schedule.json> [--id f005] [--existing schedules] [--specs desk/items]',
        );
        return 2;
      }
      [file] = positionals;
      itemId = values.id ?? basename(file, '.json');
      if (!validId(itemId) || basename(file) !== itemId + '.json')
        fail('the file name must be the slot ID followed by .json');
      if (readSeedIds(join(ROOT, 'desk/kit.json')).includes(itemId))
        fail(`creator seed slot ${itemId} is reserved`);
    }

    const existing = resolve(values.existing ?? join(ROOT, 'schedules'));
    if (!metadata && validId(itemId) && resolve(file) === join(existing, `${itemId}.json`))
      skipId = itemId;
    const bytes = readScheduleBytes(file);
    if (
      metadata &&
      (metadata.bytes !== bytes.length ||
        metadata.sha256 !== createHash('sha256').update(bytes).digest('hex'))
    ) {
      fail('submission.json does not match the size and digest recorded by the gate');
    }
    const { stats } = checkAgainstBase({
      text: decodeSchedule(bytes),
      itemId,
      existing,
      skipId,
      specs: resolve(values.specs ?? join(ROOT, 'desk', 'items')),
    });
    return finish(out, {
      stage: 'schedule',
      kind: 'add',
      accepted: true,
      item_id: itemId,
      summary: statsSummary(itemId, stats),
    });
  } catch (error) {
    return finish(out, {
      stage: 'schedule',
      accepted: false,
      reason: error.code === 'ENOENT' ? 'the gate or schedule file was not found' : error.message,
    });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = main();
