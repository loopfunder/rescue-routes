import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { sample, tinyCity } from './schedule-fixtures.mjs';

// Exercise the page entry point offline. Canvas drawing is counted, not rasterized.
class Element {
  children = [];
  attributes = new Map();
  style = { setProperty() {} };
  textContent = '';
  hidden = false;
  clientWidth = 320;
  clientHeight = 245;
  draws = 0;
  get firstElementChild() { return this.children[0]; }
  get hash() { return this.href; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  add(child) { this.append(child); }
  createTHead() { return new Element(); }
  createTBody() { return new Element(); }
  insertRow() { return new Element(); }
  insertCell() { return new Element(); }
  setAttribute(name, value) { this.attributes.set(name, value); }
  removeAttribute(name) { this.attributes.delete(name); if (name === 'href') delete this.href; }
  addEventListener() {}
  scrollIntoView() {}
  getContext() {
    return new Proxy({ drawImage: () => this.draws++ }, {
      get: (ctx, key) => ctx[key] ?? (() => {}),
    });
  }
}

async function page(t, initial, stale = false) {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const ids = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(m => [m[1], new Element()]));
  const get = id => ids.get(id);
  get('play').append(new Element());
  const city = tinyCity();
  city.title = 'Market ward';
  for (const [i, loc] of city.locations.entries()) loc.name = ['Depot', 'Market', 'Pantry'][i];
  const stats = { kg: 12, available: 2, completed: 2, drive: 8, volunteers: 1, pooled: 1, slack: 9 };
  const good = { ...sample('f001'), stats, baseline: stats, totalKg: 12, author: 'Rae' };
  const bad = { ...good, id: 'f005', notes: 'Finish with o999 on volunteer v01.' };
  const slow = { ...good, id: 'f006', instance: 'later' };
  const schedules = [good, bad, slow];
  if (stale) schedules.push({...good,id:'f004'});
  const book = { schedules, items: schedules.map(p => ({ item_id: p.id, detail: { tier: 'starter' } })) };
  let rejectFetch, nextFrame = 0;
  const frames = new Set();
  const listeners = {};
  const location = { hash: initial };
  const globals = {
    location, document: { getElementById: get, createElement: () => new Element(), addEventListener() {} },
    Option: Element, devicePixelRatio: 1, ResizeObserver: class { observe() {} },
    addEventListener: (name, fn) => { listeners[name] = fn; },
    requestAnimationFrame: () => { frames.add(++nextFrame); return nextFrame; },
    cancelAnimationFrame: id => frames.delete(id),
    fetch: async path => {
      if (path === './schedules/index.json') return { ok: true, json: () => book };
      if (path === './instances/later.json') await new Promise((_, reject) => { rejectFetch = reject; });
      assert.equal(path, './instances/tiny.json');
      return { ok: true, json: () => city };
    },
  };
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else delete globalThis[name];
    });
  }
  await import('../src/main.js?' + encodeURIComponent(t.name));
  return { get, frames, failLoad: () => rejectFetch(Error('Shift unavailable')),
    select: hash => { location.hash = hash; return listeners.hashchange(); } };
}

test('a failed replay clears the dispatch and its controls before another selection', async t => {
  const { get, select, frames } = await page(t, '#f001');
  assert.equal(get('kg').textContent, '12');
  assert.equal(get('download').href, './schedules/f001.json');
  get('volunteer').onchange({ target: { value: 'v01' } });
  get('manifest-link').onclick();
  get('compare').onclick();
  get('play').onclick();
  assert.equal(frames.size, 1);
  await select('#f005');
  assert.equal(get('dispatch').hidden, true);
  assert.equal(get('manifest').hidden, true);
  assert.equal(get('replay-status').hidden, false);
  assert.equal(get('replay-status').textContent, 'Verified route detail unavailable.');
  assert.equal(frames.size, 0);
  assert.equal(get('map').width, 0);
  assert.equal(get('clock').value, '--:--');
  assert.equal(get('details').open, false);
  assert.equal(get('compare').attributes.get('aria-expanded'), 'false');
  for (const id of ['volunteer', 'map-volunteer', 'play', 'time', 'compare'])
    assert.equal(get(id).disabled, true, id);
  for (const id of ['name', 'notes', 'shift-id', 'sheet', 'tier', 'kg', 'share', 'orders', 'drive', 'fleet', 'author'])
    assert.equal(get(id).textContent, '', id);
  assert.equal(get('download').href, undefined);
  assert.ok(get('cards').children.every(a => !a.attributes.has('aria-current')));
  const draws = get('map').draws;
  get('map-volunteer').onchange({ target: { value: 'v01' } });
  get('play').onclick();
  get('compare').onclick();
  get('time').oninput({ target: { value: '450' } });
  assert.equal(frames.size, 0);
  assert.equal(get('map').draws, draws);
  assert.equal(get('comparison').hidden, true);
  for (const id of ['timeline', 'unserved', 'comparison', 'volunteer', 'map-volunteer'])
    assert.equal(get(id).children.length, 0, id);
  await select('#f001');
  assert.equal(get('dispatch').hidden, false);
  assert.equal(get('manifest').hidden, false);
  assert.equal(get('replay-status').hidden, true);
  assert.equal(get('download').href, './schedules/f001.json');
  assert.equal(get('timeline').children.length, 1);
  assert.ok(get('map').draws > draws);
});

test('a failed initial detail leaves catalogue navigation working', async t => {
  const { get, select } = await page(t, '#f005');
  await select('#f001');
  assert.equal(get('kg').textContent, '12');
  assert.equal(get('play').disabled, false);
});

test('an older failed shift load cannot clear the newer replay', async t => {
  const { get, select, failLoad } = await page(t, '#f001');
  const pending = select('#f006');
  await select('#f001');
  failLoad();
  await pending;
  assert.equal(get('name').textContent, 'Market pair');
  assert.equal(get('download').href, './schedules/f001.json');
});

test('an old published index cannot restore the retired pilot before the first desk read', async t => {
  const {get} = await page(t,'#f004',true);
  assert.equal(get('cards').children.some(card=>card.hash==='#f004'),false);
  assert.equal(get('download').href,'./schedules/f001.json');
});
