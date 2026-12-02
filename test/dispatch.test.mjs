import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));

test('bakery shift pins twenty-five weighted donations and five volunteers', () => {
  assert.ok(existsSync('instances/morning-bakery.json'), 'missing bakery benchmark');
  const shift = read('instances/morning-bakery.json');
  assert.equal(shift.orders.length, 25);
  assert.equal(shift.volunteers.length, 5);
  assert.ok(
    shift.orders.every((order) => Number.isInteger(order.weight_kg) && order.weight_kg > 0),
  );
});
test('checker rejects a courier delivering before collection', async () => {
  assert.ok(existsSync('tools/desk-check/schedule.mjs'), 'missing schedule checker');
  const { evaluate } = await import('../tools/desk-check/schedule.mjs');
  const { tinyCity, sample } = await import('./schedule-fixtures.mjs');
  const p = sample();
  p.routes[0].stops[0].action = 'dropoff';
  assert.throws(() => evaluate(p, tinyCity()), /pickup/);
});
test('every assigned item has a tier, sizing notes and a visible preview', () => {
  for (let n = 1; n <= 33; n++) {
    const id = 'f' + String(n).padStart(3, '0');
    assert.ok(existsSync('desk/items/' + id + '.json'), 'missing slot ' + id);
    const item = read('desk/items/' + id + '.json');
    assert.match(item.detail.preview, /^thumbs\//);
    assert.ok(item.detail.summary.length > 60);
    assert.equal(item.spec.tier, item.detail.tier);
    assert.ok(item.detail.effort.minutes > 0 && item.detail.needs.length >= 3);
  }
});
test('the dispatch book supplies an accessible map, clock and catalogue', () => {
  const html = readFileSync('index.html', 'utf8');
  for (const word of ['<canvas', 'type="range"', 'Route studies', 'Rescue Routes', '#catalogue'])
    assert.ok(html.includes(word), 'missing ' + word);
});

test('catalogue and slot artwork use the full phone column at their natural aspect ratio', () => {
  const css = readFileSync('src/style.css', 'utf8');
  const phone = css.split('@media (max-width: 650px) {')[1];
  assert.match(phone, /\.cards\s*\{\s*grid-template-columns: 1fr;/);
  assert.match(phone, /\.slot-row\s*\{\s*grid-template-columns: minmax\(0, 1fr\);/);
  assert.doesNotMatch(phone, /\.card\s*\{[^}]*grid-template-columns: 32%/);
  for (const selector of ['.card img', '.slot-row img']) {
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(match => match[1].trim() === selector)
      .map(match => match[2]).join('\n');
    assert.match(rules, /width: 100%;/);
    assert.match(rules, /height: auto;/);
    assert.match(rules, /object-fit: contain;/);
    assert.doesNotMatch(rules, /object-fit: cover|(?:width|height):\s*\d+px/);
  }
});
