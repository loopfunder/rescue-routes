import test from 'node:test';
import assert from 'node:assert/strict';
import { itineraries, vehiclePosition } from '../src/replay.js';
import { clockLabel } from '../src/routing.js';
import { sample, tinyCity } from './schedule-fixtures.mjs';
test('vehicles follow a block at a time and return with an empty load', () => {
  const city = tinyCity(),
    [route] = itineraries(city, sample());
  assert.equal(route.peak, 12);
  assert.deepEqual(
    route.events.map((e) => e.loadAfter),
    [5, 12, 7, 0, 0],
  );
  for (const [m, x, y] of [
    [359, 0, 0],
    [361, 1, 0],
    [362, 2, 0],
    [365, 2, 1],
    [366, 2, 2],
    [369, 1, 2],
    [370, 0, 2],
    [372, 0, 0],
    [1260, 0, 0],
  ]) {
    const pos = vehiclePosition(city, route, m);
    assert.deepEqual([pos.x, pos.y], [x, y]);
  }
  assert.equal(clockLabel(1260), '21:00');
});
test('slack before driving, window waiting and service are stationary', () => {
  const city = tinyCity(),
    p = sample();
  p.routes[0].stops.forEach((s) => (s.arrive_min += 5));
  city.orders[0].pickup_window[0] = 370;
  const [route] = itineraries(city, p);
  assert.deepEqual(vehiclePosition(city, route, 363), { x: 0, y: 0 });
  assert.deepEqual(vehiclePosition(city, route, 369), { x: 2, y: 0 });
});

test('load bars cover every minute from departure at the depot to return', async () => {
  const replay = await import('../src/replay.js');
  assert.equal(typeof replay.loadIntervals, 'function', 'missing time-scaled cargo intervals');
  const [route] = itineraries(tinyCity(), sample());
  assert.deepEqual(
    replay.loadIntervals(route).map((i) => [i.minutes, i.kg]),
    [
      [3, 0],
      [1, 5],
      [3, 12],
      [1, 7],
      [4, 0],
    ],
  );
});
