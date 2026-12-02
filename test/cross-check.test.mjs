import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, compareEdges } from '../tools/desk-check/schedule.mjs';
import { sample, tinyCity } from './schedule-fixtures.mjs';

// Independent discrete clock: walk one block per tick, keeping an explicit cargo list.
// Recompute mass from the cargo contents at every stop.
function simulate(plan, city) {
  const seen = [],
    fleet = [];
  let kg = 0,
    drive = 0,
    completed = 0,
    pooled = 0,
    slack = 1440;
  for (const r of plan.routes) {
    const v = city.volunteers.find((v) => v.id === r.volunteer);
    if (!v || fleet.includes(v.id)) return null;
    fleet.push(v.id);
    let { x, y } = city.locations[v.home_loc],
      t = v.shift_window[0];
    const cargo = [];
    function walk(to) {
      const dest = city.locations[to];
      while (x !== dest.x) {
        x += Math.sign(dest.x - x);
        t++;
        drive++;
      }
      while (y !== dest.y) {
        y += Math.sign(dest.y - y);
        t++;
        drive++;
      }
    }
    for (const s of r.stops) {
      const o = city.orders.find((o) => o.id === s.order);
      const collect = s.action === 'pickup',
        win = collect ? o.pickup_window : o.dropoff_window;
      walk(collect ? o.pickup_loc : o.dropoff_loc);
      if (t > s.arrive_min || s.arrive_min > win[1]) return null;
      while (t < s.arrive_min || t < win[0]) t++;
      if (collect) {
        if (seen.includes(o.id)) return null;
        seen.push(o.id);
        if (cargo.length) pooled++;
        cargo.push({ o, loaded: t + o.service_min });
      } else {
        const at = cargo.findIndex((entry) => entry.o.id === o.id);
        if (at < 0) return null;
        const spare = o.max_transit_min - (t - cargo[at].loaded);
        if (spare < 0) return null;
        slack = Math.min(slack, spare);
        cargo.splice(at, 1);
        completed++;
        kg += o.weight_kg;
      }
      if (cargo.reduce((sum, entry) => sum + entry.o.weight_kg, 0) > v.capacity_kg) return null;
      for (let j = 0; j < o.service_min; j++) t++;
    }
    walk(v.home_loc);
    if (cargo.length || t > v.shift_window[1]) return null;
  }
  return {
    kg,
    completed,
    drive,
    pooled,
    slack,
    volunteers: fleet.length,
    available: city.orders.length,
    instance: city.id,
  };
}
test('960 generated schedules agree with an independent minute-by-minute cargo simulator', () => {
  let seed = 127;
  const pick = (n) => {
    seed = (Math.imul(1103515245, seed) + 12345) >>> 0;
    return (seed >>> 12) % n;
  };
  let accepted = 0,
    rejected = 0;
  for (let i = 0; i < 960; i++) {
    const c = tinyCity(),
      p = sample(),
      v = c.volunteers[0],
      r = p.routes[0],
      wait = pick(5),
      dx = 1 + pick(4),
      dy = 1 + pick(4),
      start = 360 + pick(101);
    c.locations[1].x = c.locations[2].x = dx;
    c.locations[2].y = dy;
    for (const v of c.volunteers) v.shift_window = [start, start + 70];
    for (const o of c.orders) {
      o.weight_kg = 1 + pick(9);
      o.pickup_window = [start + dx + wait, start + 40];
      o.dropoff_window = [start + 10, start + 60];
      o.service_min = 1 + pick(3);
    }
    v.capacity_kg = c.orders.reduce((a, o) => a + o.weight_kg, 0);
    const [a, b] = c.orders,
      first = start + dx,
      second = first + wait + a.service_min,
      third = second + b.service_min + dy,
      fourth = Math.max(third, a.dropoff_window[0]) + a.service_min;
    r.stops.forEach((s, j) => (s.arrive_min = [first, second, third, fourth][j]));
    switch (i % 12) {
      case 0:
        v.capacity_kg--;
        break;
      case 1:
        r.stops[2].arrive_min--;
        break;
      case 2:
        [r.stops[0], r.stops[2]] = [r.stops[2], r.stops[0]];
        break;
      case 3:
        a.max_transit_min = Math.max(third, a.dropoff_window[0]) - second - 1;
        break;
      case 4:
        p.routes.push(structuredClone(r));
        break;
      case 5:
        a.dropoff_window[1] = third - 1;
        break;
      case 6:
        v.shift_window[1] = fourth + b.service_min + dx + dy - 1;
        break;
      case 7:
        r.stops.pop();
        break;
      case 8:
        r.stops[1].order = a.id;
        break;
      case 9:
        p.routes[0].volunteer = 'v02';
        c.volunteers[1].capacity_kg = v.capacity_kg;
        break;
    }
    const expected = simulate(p, c);
    if (expected) {
      accepted++;
      assert.deepEqual(evaluate(p, c).stats, expected);
    } else {
      rejected++;
      assert.throws(() => evaluate(p, c));
    }
  }
  assert.ok(accepted >= 200 && rejected >= 600);
});
test('equivalent volunteers, route ordering and service timestamps cannot disguise a copy', () => {
  const city = tinyCity(),
    p = sample();
  p.routes = [
    { volunteer: 'v01', stops: [p.routes[0].stops[0], p.routes[0].stops[2]] },
    { volunteer: 'v02', stops: [p.routes[0].stops[1], p.routes[0].stops[3]] },
  ];
  const original = evaluate(p, city);
  p.routes.reverse();
  for (const r of p.routes) {
    r.volunteer = r.volunteer === 'v01' ? 'v02' : 'v01';
    for (const s of r.stops) s.arrive_min++;
  }
  assert.throws(
    () => compareEdges(original.edges, evaluate(p, city).edges, 12, 'f001'),
    /0 of .* links differ/,
  );
});
