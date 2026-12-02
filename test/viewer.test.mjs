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
  focus() { document.activeElement = this; }
  getContext() {
    return new Proxy({ drawImage: () => this.draws++ }, {
      get: (ctx, key) => ctx[key] ?? (() => {}),
    });
  }
}

async function page(t, initial, studies = [], returnState = null, stale = false) {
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
  const book = { schedules, items: schedules.map(p => ({ item_id: p.id, detail: { tier: 'starter' } })).concat(studies) };
  let rejectFetch, nextFrame = 0;
  const frames = new Set();
  const listeners = {};
  const location = { hash: initial };
  const globals = {
    history: { state: returnState, replaceState(state) { this.state = state; } },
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
  const viewer = await import('../src/main.js?' + encodeURIComponent(t.name));
  return { viewer, get, frames, failLoad: () => rejectFetch(Error('Shift unavailable')),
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


test('a numbered desk link opens its source study and puts keyboard focus on the matching heading', async t => {
  const item = JSON.parse(readFileSync(new URL('../desk/items/f300.json', import.meta.url)));
  const {get, select} = await page(t, '#f300', [item]);
  assert.equal(get('study-search').value, 'f300');
  assert.equal(get('slot-list').children.length, 1);
  assert.equal(document.activeElement.textContent, item.title);
  const group = get('slot-list').children[0].children[2];
  assert.equal(group.children[1].hidden, true);
  await select('#f001');
  assert.equal(get('name').textContent, 'Market pair');
});

for (const control of ['availability', 'data']) {
  test('Back restores the study ' + control + ' control with a fresh availability check', async t => {
    const item = JSON.parse(readFileSync(new URL('../desk/items/f300.json', import.meta.url)));
    const expanded = control === 'data';
    const returnState = { other: 'preserved', rescueStudy: {
      id: item.item_id, control, expanded, filter: item.detail.tier, shown: 16, query: 'f300',
    } };
    const {get} = await page(t, '', [item], returnState);
    const row = get('slot-list').children[0];
    const details = row.children[1].children[3];
    const availability = row.children[2];
    assert.equal(get('study-search').value, 'f300');
    assert.equal(document.activeElement, expanded ? details.children.at(-1) : availability.children[0]);
    assert.equal(details.open, expanded);
    assert.equal(availability.children[1].hidden, true);
    assert.equal(availability.children[1].href, undefined);
    assert.deepEqual(history.state, returnState);
    get('study-search').oninput();
    assert.deepEqual(history.state, {other:'preserved'});
  });
}

test('returning to a newly filled study focuses search without offering another reservation', async t => {
  const {get} = await page(t, '', [], {rescueStudy:{
    id:'f005', control:'availability', expanded:false, filter:'All', shown:4, query:'f005',
  }});
  assert.equal(get('slot-list').children.length, 0);
  assert.equal(document.activeElement, get('study-search'));
});

test('Back from a replay to the empty fragment revokes an in-flight desk check', async t => {
  const item = JSON.parse(readFileSync(new URL('../desk/items/f033.json', import.meta.url)));
  const {get, select} = await page(t, '#f001', [item]);
  const [button, link, message] = get('slot-list').children[0].children[2].children;
  let signal;
  const response = Promise.withResolvers();
  Object.defineProperty(globalThis, 'fetch', {configurable:true, value: (_url, options) => {
    signal = options.signal;
    return response.promise;
  }});
  const pending = button.onclick();
  assert.equal(message.textContent, 'Reading the desk…');
  await select('');
  response.resolve({ok:true, json:async () => ({})});
  await pending;
  assert.equal(signal.aborted, true);
  assert.equal(message.textContent, 'Source study');
  assert.equal(link.hidden, true);
});

test('an old published index cannot restore the retired pilot before the first desk read', async t => {
  const {get} = await page(t,'#f004',[],null,true);
  assert.equal(get('cards').children.some(card=>card.hash==='#f004'),false);
  assert.equal(get('download').href,'./schedules/f001.json');
});


test('the catalogue applies a delayed open board without undoing a newer explicit refusal', async t => {
  const item = JSON.parse(readFileSync(new URL('../desk/items/f033.json', import.meta.url)));
  const {viewer, get} = await page(t, '', [item]);
  const snapshot = {
    board: {project:{slug:'rescue-routes',state:'open'}, items:[{...item,state:'open'}]},
    live:[], accepted:new Set(), retired:new Set(['f004']), available:true,
  };
  const sequence = viewer.startBoardRead();
  const row = get('slot-list').children[0];
  const group = row.children[2];
  const [button, link, status] = group.children;
  row.querySelector = selector => selector === 'button' ? button : null;
  group.closest = () => row;
  group.isConnected = true;
  Object.defineProperty(globalThis, 'fetch', {configurable:true, value:async () => ({
    ok:true, json:async () => ({...snapshot.board, items:[]}),
  })});
  await button.onclick();
  assert.equal(status.textContent, 'No matching open desk row.');
  viewer.applyDeskView(viewer.currentBook(), snapshot, viewer.availabilityEpoch, sequence);
  await Promise.resolve();
  assert.equal(get('slot-list').children[0].children[2], group);
  assert.equal(status.textContent, 'No matching open desk row.');
  assert.equal(link.href, undefined);
  assert.equal(get('open-count').textContent, '0 open on the desk');
});

test('a held explicit brief cannot grant a link between a newer board dispatch and its catalogue update', async t => {
  const item = JSON.parse(readFileSync(new URL('../desk/items/f033.json', import.meta.url)));
  const {viewer, get} = await page(t, '', [item]);
  const row = get('slot-list').firstElementChild;
  const group = row.children[2];
  const [button, link] = group.children;
  row.querySelector = selector => selector === 'button' ? button : null;
  group.closest = () => row;
  group.isConnected = true;

  const board = {project:{slug:'rescue-routes',state:'open'}, items:[{...item,state:'open'}]};
  const briefStarted = Promise.withResolvers();
  const brief = Promise.withResolvers();
  Object.defineProperty(globalThis, 'fetch', {configurable:true, value:async url => {
    if (url.endsWith('action=board')) return {ok:true, json:async () => board};
    assert.ok(url.endsWith('action=brief&item=f033'));
    briefStarted.resolve();
    return {ok:true, text:() => brief.promise};
  }});
  const checking = button.onclick();
  await briefStarted.promise;
  const poll = viewer.startBoardRead();
  brief.resolve(
    'Title: ' + item.title + '\nFile: ' + item.slot_path + '\nItem: ' + item.item_id +
    ' (' + item.points + ' points, merged automatically when the check passes, state open)\n\nAcceptance:\n' +
    item.acceptance + '\n\nBrief:\n' + item.brief
  );
  await checking;
  assert.equal(link.href, undefined);

  viewer.applyDeskView(viewer.currentBook(), {
    board:{...board, items:[{...item, state:'reserved'}]}, live:[], available:true,
    retired:new Set(), accepted:new Set(),
  }, viewer.availabilityEpoch, poll);
  const updated = get('slot-list').firstElementChild;
  assert.equal(updated.attributes.get('data-state'), 'unavailable');
  assert.equal(updated.children[2].children[1].href, undefined);
  assert.equal(get('open-count').textContent, '0 open on the desk');
});
