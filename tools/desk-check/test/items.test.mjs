import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { buildAllItems } from '../make-items.mjs';
import { makeInstance, scenarios } from '../../make-instances.mjs';
import { evaluate, meetFloor } from '../schedule.mjs';
import { greedy } from '../../greedy.mjs';
const read = (p) => JSON.parse(readFileSync(p));
const items = buildAllItems();
test('generator reproduces every slot, including the three balanced open tiers', () => {
  assert.equal(items.length, 233);
  assert.deepEqual(
    readdirSync('desk/items').sort(),
    items.map((i) => i.item_id + '.json'),
  );
  assert.deepEqual(read('desk/legacy.json'), []);
  for (const item of items) assert.deepEqual(read('desk/items/' + item.item_id + '.json'), item);
  for (const [tier, value] of [
    ['starter', 1],
    ['standard', 3],
    ['showcase', 6],
  ]) {
    const assigned = items.slice(3,33).filter((i) => i.detail.tier === tier);
    assert.equal(assigned.length, 10);
    assert.ok(assigned.every((i) => i.points === value));
  }
});
test('all pinned cities regenerate exactly, including the 250-order, 35-volunteer shift', () => {
  for (const [i, s] of scenarios.entries())
    assert.deepEqual(read('instances/' + s[0] + '.json'), makeInstance(s, i));
});
for (const [i, tier] of ['starter', 'standard', 'showcase'].entries()) {
  const item = items[3 + i * 10],
    city = read('instances/' + item.spec.instance + '.json');
  test(tier + ' rejects a plausible nearest-feasible solo-load schedule', () => {
    const p = {
      id: item.item_id,
      instance: city.id,
      title: 'Nearest counter',
      notes: 'Take one load at a time.',
      routes: greedy(city),
    };
    assert.throws(() => meetFloor(evaluate(p, city).stats, item.spec), /needs at least/);
  });
}
test('generated briefs, acceptance and public needs disclose both distance floors and the shared-order rule', () => {
  for (const item of items) {
    for (const text of [item.brief, item.acceptance, item.detail.needs.join(' ')]) {
      for (const expected of [item.spec.min_distance_pct + '%', 'order links', 'driven legs', 'higher', 'shared orders', 'seed']) {
        assert.ok(text.includes(expected), item.item_id + ' lacks ' + expected);
      }
    }
    assert.ok(item.detail.needs.every((line) => line.length <= 120));
  }
});

test('the locally built catalogue carries the complete current requirements for every item', {
  skip: !existsSync('schedules/index.json') && 'local catalogue has not been built',
}, () => {
  assert.deepEqual(read('schedules/index.json').items, items);
});
