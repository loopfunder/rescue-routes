import { clockLabel } from './routing.js';
import { itineraries, loadIntervals } from './replay.js';
import { routeExplanation } from './route-explanation.js';
import { makeMap } from './map.js';
import {credit, slotStatus} from './exhibition-state.js';
import {matchesBrief,readOpening} from './desk-state.js';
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
let deskView = {accepted:new Set(),board:null,live:[],retired:new Set(['f004']),available:false};
const briefs = new Map();
let returnClaim = globalThis.history?.state?.dispatchClaim;
if (returnClaim) {
  filter = history.state.dispatchTier || 'All';
  shown = history.state.dispatchShown || 4;
}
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
export function pause() {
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
  if (city && $('map').clientWidth > 0) {
    draw = makeMap($('map'), city, routes, selection);
    draw(minute);
    $('map').dispatchEvent?.(new Event('projectionchange'));
  }
}
export const mapPoint = (x,y) => draw.toWorld?.(x,y);
export const screenPoint = point => draw.toScreen?.(point);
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
    foot.append(node('span', 'Scheduled by ' + credit(p.author)), node('span', 'Replay ↗'));
    div.append(foot);
    a.append(img, div);
    cards.append(a);
  }
  $('piece-count').textContent = pieces.length + ' schedules';
  return pieces;
}
function shiftRows() {
  return book.items
    .map((item) => ({ item, status: statusFor(item) }))
    .filter(
      ({ item, status }) =>
        Number(item.item_id.slice(1)) > 3 &&
        !['published', 'accepted', 'retired', 'unavailable'].includes(status.kind),
    );
}
let revealedHash;
function revealShift() {
  if (
    !deskView.available ||
    revealedHash === location.hash ||
    document.body?.classList.contains('history-mode')
  )
    return;
  const id = location.hash.slice(1);
  if (!/^f\d{3}$/.test(id)) return;
  const index = shiftRows().findIndex(({ item }) => item.item_id === id);
  if (index < 0) return;
  revealedHash = location.hash;
  filter = 'All';
  shown = Math.max(shown, index + 1);
  slots();
  const title = $('shift-' + id).querySelector('h3');
  title.tabIndex = -1;
  title.focus();
}
function slots() {
  const focusKey = returnClaim || document.activeElement?.getAttribute('data-focus');
  const rows = shiftRows();
  const items = rows.filter(({ item }) => filter === 'All' || item.detail.tier === filter);
  $('slot-count').textContent = deskView.available
    ? rows.filter((row) => row.status.kind === 'open').length + ' open'
    : 'Availability unconfirmed';
  $('filters').replaceChildren();
  for (const f of ['All', 'starter', 'standard', 'showcase']) {
    const btn = node('button', cap(f));
    btn.type = 'button';
    btn.setAttribute('data-focus', 'tier-' + f);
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
  for (const { item, status } of items.slice(0, shown)) {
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
          effort.model +
          ' effort',
        'slot-meta',
      ),
      node('h3', item.title),
      node('p', item.detail.summary),
    );
    row.id = 'shift-' + item.item_id;
    row.dataset.state = status.kind;
    row.append(img, d);
    const label = node('span', '', 'shift-status');
    if (status.kind === 'open') {
      label.textContent = 'Checking brief…';
      label.dataset.focus = item.item_id;
      label.tabIndex = -1;
      confirmBrief(item, row, label);
    } else if (status.kind === 'unknown') label.textContent = 'Desk availability unconfirmed';
    else {
      label.tabIndex = 0;
      label.textContent =
        (status.kind === 'claimed' ? 'Route in progress' : 'Being checked') + ' · ' + status.handle;
    }
    row.append(label);
    $('slot-list').append(row);
  }
  $('more').hidden = shown >= items.length;
  document.dispatchEvent?.(new Event('dispatchrowschange'));
  if (focusKey)
    document
      .querySelector('[data-focus="' + CSS.escape(focusKey) + '"]')
      ?.focus({ preventScroll: true });
}

function statusFor(item) {
  return slotStatus(
    item,
    deskView.available ? deskView.board : null,
    deskView.live,
    deskView.retired,
    book.schedules,
    deskView.accepted,
  );
}

async function confirmBrief(item, row, label) {
  const id = item.item_id;
  let pending = briefs.get(id);
  if (!pending) {
    pending = fetch(
      'https://loopfunder.com/api/desk?action=brief&project=rescue-routes&item=' + id,
      { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(8000) },
    )
      .then(async (res) => res.ok && matchesBrief(await res.text(), item))
      .catch(() => false);
    briefs.set(id, pending);
  }
  const ready = await pending;
  if (!ready) briefs.delete(id);
  if (!row.isConnected || statusFor(item).kind !== 'open') return;
  if (!ready) {
    label.textContent = 'Brief unconfirmed';
    label.dataset.retry = '';
    return;
  }
  const link = node('a', 'Claim ' + id.toUpperCase() + ' ↗');
  link.href = desk + '?claim=' + id;
  link.setAttribute('aria-label', 'Claim ' + id.toUpperCase() + ' · ' + item.title);
  link.dataset.focus = id;
  link.onclick = async (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (link.getAttribute('aria-busy') === 'true') return;
    link.focus({ preventScroll: true });
    link.setAttribute('aria-busy', 'true');
    const startingPage = location.href;
    const eligible = await readOpening(item, AbortSignal.timeout(8000)).catch(() => false);
    link.removeAttribute('aria-busy');
    if (
      !row.isConnected ||
      document.hidden ||
      document.body.classList.contains('history-mode') ||
      location.href !== startingPage ||
      document.activeElement !== link
    )
      return;
    if (eligible && statusFor(item).kind === 'open') {
      history.replaceState(
        { ...history.state, dispatchClaim: id, dispatchTier: filter, dispatchShown: shown },
        '',
      );
      location.assign(link.href);
    } else {
      briefs.delete(id);
      label.textContent = 'Opening unconfirmed · check the project board';
      label.dataset.retry = '';
      link.replaceWith(label);
      label.tabIndex = -1;
      label.focus();
    }
  };
  const restore = document.activeElement === label;
  label.replaceWith(link);
  if (restore || returnClaim === id) link.focus({ preventScroll: !returnClaim });
  if (returnClaim === id) {
    returnClaim = undefined;
    const { dispatchClaim, dispatchTier, dispatchShown, ...rest } = history.state || {};
    history.replaceState(rest, '');
  }
}

export const currentBook = () => book;
export const currentShift = () => piece?.id;

export function applyDeskView(nextBook, nextDesk) {
  const selected = piece?.id;
  const filtered = {
    ...nextBook,
    schedules: nextBook.schedules.filter((p) => !nextDesk.retired.has(p.id)),
  };
  const changed = JSON.stringify(filtered) !== JSON.stringify(book);
  const viewChanged =
    JSON.stringify([
      nextDesk.available,
      nextDesk.board?.items,
      nextDesk.board?.project?.state,
      nextDesk.live,
      [...nextDesk.retired],
      [...nextDesk.accepted],
    ]) !==
    JSON.stringify([
      deskView.available,
      deskView.board?.items,
      deskView.board?.project?.state,
      deskView.live,
      [...deskView.retired],
      [...deskView.accepted],
    ]);
  book = filtered;
  deskView = nextDesk;
  if (changed) {
    briefs.clear();
    const pieces = catalogue();
    const active = pieces.find((p) => p.id === selected);
    if (active && JSON.stringify(active) !== JSON.stringify(piece)) selectPiece(active);
    else if (active) {
      const card = [...$('cards').children].find((a) => a.hash === '#' + selected);
      card?.setAttribute('aria-current', 'true');
    } else if (pieces.length) selectPiece(pieces[0]);
    else {
      ++request;
      clearReplay();
    }
  }
  if (changed || viewChanged || document.querySelector('#slot-list .shift-status[data-retry]'))
    slots();
  revealShift();
}
async function selectPiece(p) {
  const no = ++request;
  pause();
  try {
    const shift = shiftCache.get(p.instance) ?? await json('./instances/' + p.instance + '.json');
    if (no !== request || !book.schedules.some(s => s.id === p.id)) return false;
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
  $('author').textContent = credit(p.author);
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
  const index = await json('./schedules/index.json');
  book = {...index,schedules:index.schedules.filter(p => !deskView.retired.has(p.id))};
} catch {
  clearReplay();
  book = {items:[],schedules:[]};
}
{
  const pieces = catalogue();
  slots();
  const fromHash = () => book.schedules.find((p) => '#' + p.id === location.hash);
  const loadHash = async () => {
    revealedHash = undefined;
    revealShift();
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
    const firstNew = $('slot-list').children.length;
    shown += 6;
    slots();
    const heading = $('slot-list').children[firstNew]?.querySelector('h3');
    if (heading) { heading.tabIndex = -1; heading.focus(); }
  };
  new ResizeObserver(redraw).observe($('map'));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pause();
  });
}
