import { clockLabel } from './routing.js';
import { itineraries, loadIntervals } from './replay.js';
import { routeExplanation } from './route-explanation.js';
import { makeMap } from './map.js';
const $ = (id) => document.getElementById(id);
const node = (tag, text, cls) => {
  const n = document.createElement(tag);
  if (text !== undefined) n.textContent = text;
  if (cls) n.className = cls;
  return n;
};
const desk = 'https://loopfunder.com/help-build/rescue-routes';
const pretty = (n) => n.toLocaleString('en-US');
const cap = (s) => s[0].toUpperCase() + s.slice(1);
let book,
  piece,
  city,
  routes = [],
  minute = 360,
  playing = false,
  raf = 0,
  draw = () => {},
  selection = '',
  request = 0,
  filter = 'All',
  shown = 4;
const shiftCache = new Map();
async function json(url) {
  const r = await fetch(url);
  if (!r.ok) throw Error('Could not load ' + url);
  return r.json();
}
function setClock(value) {
  minute = Math.max(360, Math.min(1260, value));
  $('time').value = Math.floor(minute);
  $('clock').value = clockLabel(minute);
  $('time').setAttribute('aria-valuetext', clockLabel(minute));
  draw(minute);
}
function pause() {
  playing = false;
  cancelAnimationFrame(raf);
  $('play').setAttribute('aria-label', 'Play shift');
  $('play').firstElementChild.textContent = '▶';
}
function play() {
  if (!piece) return;
  if (playing) {
    pause();
    return;
  }
  const first = Math.min(...routes.map((r) => r.v.shift_window[0])),
    last = Math.max(...routes.map((r) => r.events.at(-1).end));
  if (minute >= last || minute < first) setClock(first);
  playing = true;
  $('play').setAttribute('aria-label', 'Pause shift');
  $('play').firstElementChild.textContent = 'Ⅱ';
  let prior;
  function tick(now) {
    if (!playing) return;
    if (prior !== undefined) setClock(Math.min(last, minute + Math.min(now - prior, 250) * 0.004));
    prior = now;
    if (minute >= last) pause();
    else raf = requestAnimationFrame(tick);
  }
  raf = requestAnimationFrame(tick);
}
function redraw() {
  if (city) {
    draw = makeMap($('map'), city, routes, selection);
    draw(minute);
  }
}
function table(head, rows) {
  const t = node('table'),
    tr = node('tr');
  for (const h of head) {
    const th = node('th', h);
    th.scope = 'col';
    tr.append(th);
  }
  t.createTHead().append(tr);
  const body = t.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    for (const v of row) tr.insertCell().textContent = v;
  }
  return t;
}
function renderManifest() {
  const select = $('volunteer');
  select.replaceChildren(new Option('All volunteers', ''));
  const mapSelect = $('map-volunteer');
  mapSelect.replaceChildren(new Option('All routes', ''));
  for (const r of routes) {
    select.add(new Option(r.v.id.toUpperCase(), r.v.id));
    mapSelect.add(new Option(r.v.id.toUpperCase(), r.v.id));
  }
  const unserved = city.orders.filter(
    (o) => !piece.routes.some((r) => r.stops.some((s) => s.order === o.id)),
  );
  $('unserved-label').textContent = 'Unserved donations (' + unserved.length + ')';
  const list = node('ul');
  for (const o of unserved)
    list.append(
      node('li', o.id + ' · ' + city.locations[o.pickup_loc].name + ' · ' + o.weight_kg + ' kg'),
    );
  $('unserved').replaceChildren(list);
  $('comparison').hidden = true;
  $('compare').setAttribute('aria-expanded', 'false');
  const b = piece.baseline,
    s = piece.stats;
  $('comparison').replaceChildren(
    table(
      ['Shift totals', 'Accepted', 'Greedy'],
      [
        ['Rescued weight', s.kg + ' kg', b.kg + ' kg'],
        ['Orders completed', s.completed, b.completed],
        ['Driving minutes', s.drive, b.drive],
        ['Overlapping pickups', s.pooled, b.pooled],
        ['Minimum transit slack', s.slack + ' min', b.slack + ' min'],
      ],
    ),
    node(
      'p',
      'The reference driver takes the nearest feasible pickup and delivers it before collecting again.',
    ),
  );
  $('download').href = './schedules/' + piece.id + '.json';
  renderRoutes();
}
function renderRoutes() {
  const timeline = $('timeline');
  timeline.replaceChildren();
  for (const r of routes.filter((r) => !selection || r.v.id === selection)) {
    const d = node('details', undefined, 'route-sheet');
    d.open = Boolean(selection);
    const first = r.v.shift_window[0],
      last = r.events.at(-1).end;
    d.append(
      node(
        'summary',
        r.v.id.toUpperCase() +
          ' · ' +
          clockLabel(first) +
          '–' +
          clockLabel(last) +
          ' · peak ' +
          r.peak +
          ' / ' +
          r.v.capacity_kg +
          ' kg',
      ),
    );
    const loads = node('div', undefined, 'loads');
    loads.style.setProperty('--route', r.ink);
    loads.setAttribute('role', 'img');
    loads.setAttribute(
      'aria-label',
      'Load after each stop in kg: ' + r.events.map((e) => e.loadAfter).join(', '),
    );
    for (const interval of loadIntervals(r)) {
      const bar = node('i');
      bar.style.height = 2 + (30 * interval.kg) / r.v.capacity_kg + 'px';
      bar.style.flexGrow = interval.minutes;
      bar.title =
        clockLabel(interval.start) + ' · ' + interval.kg + ' kg for ' + interval.minutes + ' min';
      loads.append(bar);
    }
    d.append(
      node('p', 'Onboard weight through the shift'),
      loads,
      table(
        ['Arrival', 'Stop', 'Location', 'Load'],
        r.events.map((e) => [
          clockLabel(e.arrive_min),
          e.order ? (e.action === 'pickup' ? 'Collect ' : 'Deliver ') + e.order : 'Return home',
          city.locations[e.to].name,
          e.loadAfter + ' kg',
        ]),
      ),
    );
    timeline.append(d);
  }
}
function catalogue() {
  const byId = new Map(book.items.map((i) => [i.item_id, i])),
    cards = $('cards');
  cards.replaceChildren();
  const rank = { showcase: 0, standard: 1, starter: 2 };
  const pieces = [...book.schedules].sort(
    (a, b) =>
      rank[byId.get(a.id).detail.tier] - rank[byId.get(b.id).detail.tier] ||
      a.id.localeCompare(b.id),
  );
  for (const p of pieces) {
    const a = node('a', undefined, 'card');
    a.href = '#' + p.id;
    const img = node('img');
    img.src = './thumbs/' + p.id + '.svg';
    img.alt = '';
    const div = node('div', undefined, 'card-body');
    div.append(
      node('div', p.id + ' / ' + byId.get(p.id).detail.tier, 'card-meta'),
      node('h3', p.title),
      node('p', pretty(p.stats.kg) + ' kg rescued · ' + p.stats.completed + ' orders'),
    );
    const foot = node('div', undefined, 'card-foot');
    foot.append(node('span', 'By ' + p.author), node('span', 'Replay ↗'));
    div.append(foot);
    a.append(img, div);
    cards.append(a);
  }
  $('piece-count').textContent = pieces.length + ' schedules';
  return pieces;
}
function slots() {
  const occupied = new Set(book.schedules.map((s) => s.id)),
    open = book.items.filter((i) => Number(i.item_id.slice(1)) > 3 && !occupied.has(i.item_id));
  const items = open.filter((i) => filter === 'All' || i.detail.tier === filter);
  $('slot-count').textContent = open.length + ' available';
  $('filters').replaceChildren();
  for (const f of ['All', 'starter', 'standard', 'showcase']) {
    const btn = node('button', cap(f));
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(filter === f));
    btn.onclick = () => {
      filter = f;
      shown = 4;
      slots();
      [...$('filters').children].find((b) => b.textContent === cap(f)).focus();
    };
    $('filters').append(btn);
  }
  $('slot-list').replaceChildren();
  for (const item of items.slice(0, shown)) {
    const row = node('article', undefined, 'slot-row'),
      img = node('img');
    img.src = './' + item.detail.preview;
    img.alt = 'Requested ' + item.spec.instance + ' route footprint';
    img.loading = 'lazy';
    const d = node('div'),
      effort = item.detail.effort;
    d.append(
      node(
        'div',
        item.item_id +
          ' / ' +
          item.detail.tier +
          ' / ~' +
          effort.minutes +
          ' min · ' +
          effort.model,
        'slot-meta',
      ),
      node('h3', item.title),
      node('p', item.detail.summary),
    );
    const a = node('a', 'Add this piece with your own agent ↗');
    a.href = desk;
    row.append(img, d, a);
    $('slot-list').append(row);
  }
  $('more').hidden = shown >= items.length;
}
async function selectPiece(p) {
  const no = ++request;
  pause();
  try {
    const shift = shiftCache.get(p.instance) ?? await json('./instances/' + p.instance + '.json');
    if (no !== request) return false;
    shiftCache.set(p.instance, shift);
    showPiece(p, shift);
    return true;
  } catch {
    if (no === request) clearReplay();
    return false;
  }
}
function setReplayVisible(visible) {
  $('dispatch').hidden = !visible;
  $('manifest').hidden = !visible;
  for (const id of ['play', 'time', 'volunteer', 'map-volunteer', 'compare'])
    $(id).disabled = !visible;
}
function showPiece(p, shift) {
  const nextRoutes = itineraries(shift, p);
  const explanation = routeExplanation(p.notes, nextRoutes, shift, p.id);
  const item = book.items.find((i) => i.item_id === p.id);
  pause();
  piece = p;
  city = shift;
  selection = '';
  routes = nextRoutes;
  $('replay-status').hidden = true;
  $('replay-status').textContent = '';
  setReplayVisible(true);
  $('name').textContent = p.title;
  $('notes').textContent = explanation;
  $('tier').textContent = item.detail.tier;
  $('shift-id').textContent = 'Schedule / ' + p.id.toUpperCase();
  $('sheet').textContent = city.title + ' · ' + p.id.toUpperCase();
  $('kg').textContent = pretty(p.stats.kg);
  const percent = Math.round((100 * p.stats.kg) / p.totalKg);
  $('share').textContent = percent + '% of ' + pretty(p.totalKg) + ' kg available';
  $('fill').style.width = percent + '%';
  $('orders').textContent = p.stats.completed + '/' + p.stats.available;
  $('drive').textContent = p.stats.drive + ' min';
  $('fleet').textContent = p.stats.volunteers;
  $('author').textContent = p.author;
  document.title = p.title + ' · Rescue Routes';
  renderManifest();
  redraw();
  setClock(Math.min(...routes.map((r) => r.v.shift_window[0])) + 14);
  for (const a of $('cards').children) {
    if (a.hash === '#' + p.id) a.setAttribute('aria-current', 'true');
    else a.removeAttribute('aria-current');
  }
}
function clearReplay() {
  pause();
  piece = city = undefined;
  routes = [];
  selection = '';
  draw = () => {};
  setReplayVisible(false);
  $('map').width = 0;
  minute = 360;
  $('time').value = minute;
  $('time').removeAttribute('aria-valuetext');
  $('clock').value = '--:--';
  $('fill').style.width = '0%';
  for (const id of ['name', 'notes', 'shift-id', 'sheet', 'tier', 'kg', 'share', 'orders', 'drive', 'fleet', 'author', 'unserved-label'])
    $(id).textContent = '';
  for (const id of ['volunteer', 'map-volunteer', 'unserved', 'timeline', 'comparison'])
    $(id).replaceChildren();
  $('details').open = false;
  $('comparison').hidden = true;
  $('compare').setAttribute('aria-expanded', 'false');
  $('download').removeAttribute('href');
  for (const a of $('cards').children) a.removeAttribute('aria-current');
  document.title = 'Rescue Routes · The dispatch book';
  $('replay-status').hidden = false;
  $('replay-status').textContent = 'Verified route detail unavailable.';
}
try {
  book = await json('./schedules/index.json');
  const pieces = catalogue();
  slots();
  const fromHash = () => pieces.find((p) => '#' + p.id === location.hash);
  const loadHash = async () => {
    const p = fromHash();
    if (p) {
      if (await selectPiece(p)) $('dispatch').scrollIntoView({ block: 'start' });
    } else if (piece && location.hash === '#manifest') $('details').open = true;
  };
  addEventListener('hashchange', loadHash);
  if (pieces.length) {
    const selected = await selectPiece(fromHash() ?? pieces[0]);
    if (selected && fromHash()) $('dispatch').scrollIntoView();
  } else {
    $('name').textContent = 'The book is open';
    $('notes').textContent = 'Explore the open shifts below.';
    $('play').disabled = true;
    $('time').disabled = true;
  }
  if (piece && location.hash === '#manifest') $('details').open = true;
  $('cards').addEventListener('click', (e) => {
    if (e.target.closest('a')?.hash === location.hash) $('dispatch').scrollIntoView();
  });
  $('time').oninput = (e) => {
    if (!piece) return;
    pause();
    setClock(Number(e.target.value));
  };
  $('play').onclick = play;
  $('manifest-link').onclick = () => {
    if (piece) $('details').open = true;
  };
  $('volunteer').onchange = (e) => {
    if (!piece) return;
    selection = e.target.value;
    $('volunteer').value = selection;
    $('map-volunteer').value = selection;
    renderRoutes();
    redraw();
  };
  $('map-volunteer').onchange = $('volunteer').onchange;
  $('compare').onclick = () => {
    if (!piece) return;
    const c = $('comparison');
    c.hidden = !c.hidden;
    $('compare').setAttribute('aria-expanded', String(!c.hidden));
  };
  $('more').onclick = () => {
    shown += 6;
    slots();
  };
  new ResizeObserver(redraw).observe($('map'));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });
} catch {
  clearReplay();
}
