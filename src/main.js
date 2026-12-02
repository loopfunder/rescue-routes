import { clockLabel } from './routing.js';
import { itineraries, loadIntervals } from './replay.js';
import { routeExplanation } from './route-explanation.js';
import { makeMap } from './map.js';
import {countLine, credit, slotStatus} from './exhibition-state.js';
import {availabilityOrder, briefBudget, matchesBoard, pollAdmission, readBriefText, readOpening} from './desk-state.js';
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
// The last good desk board read on this page; never a local total.
let countBoard = null;
let deskView = {accepted:new Set(),board:null,live:[],retired:new Set(['f004']),available:false};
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
  renderCount();
  return pieces;
}
export function noteCountBoard(board) {
  if (board) countBoard = board;
  renderCount();
}
export function renderCount() {
  if (!book || document.body?.classList.contains('history-mode')) return;
  $('piece-count').textContent = countLine(book.schedules, countBoard);
}
const checks = new Map();
const observations = availabilityOrder();
export let availabilityEpoch = 0;
let automaticOrder;
let admission;
const takeBrief = briefBudget();
const requested = new Set();
const rowControls = new WeakMap();

export function startBoardRead() {
  const order = observations.startPoll();
  automaticOrder = undefined;
  admission?.controller.abort();
  admission = Object.assign(pollAdmission(), {
    order, reads: new Set(), controller: new AbortController(),
  });
  // Remove actionable links synchronously, before any network response.
  for (const row of $('slot-list').children) rowControls.get(row)?.withdraw();
  return order;
}

function leaveDesk() {
  ++availabilityEpoch;
  observations.clear();
  automaticOrder = undefined;
  admission?.controller.abort();
  admission = undefined;
  requested.clear();
  resetDesk();
}

async function pollBrief(item, poll) {
  const id = item.item_id;
  if (poll.reads.has(id) || !takeBrief()) return;
  poll.reads.add(id);
  const signal = AbortSignal.any([poll.controller.signal, AbortSignal.timeout(8000)]);
  const body = await readBriefText(id, signal).catch(() => null);
  if (poll !== admission) return;
  poll.briefs.set(id, body);
  const row = $('shift-' + id);
  if (row) projectRowFact(row, poll);
  studySelection();
}

function projectRowFact(row, poll) {
  const control = rowControls.get(row);
  if (!control) return;
  const {item} = control;
  if (ineligible(item)) {
    row.setAttribute('data-state', statusFor(item).kind);
    control.withdraw();
    return;
  }
  // The published specification applies to all controls, including explicit
  // checks that started after this poll.
  if (!poll.sourceMatches(item)) {
    row.setAttribute('data-state', poll.index ? 'unavailable' : 'unknown');
    control.withdraw();
    return;
  }
  if ((observations.row(item.item_id)?.order ?? 0) > poll.order) return;
  const interested = !document.hidden && !historical() &&
    (!($('study-search').value || '').trim() || requested.has(item.item_id));
  const {status, readBrief, offer} = poll.decision(item, interested);
  const positive = status === 'eligible' || status === 'confirmed';
  row.setAttribute('data-state', positive ? 'open' : status === 'pending' ? 'unknown' : status);
  if (offer && automaticOrder === poll.order) control.confirm();
  else control.withdraw(status === 'unavailable' ? 'No matching open desk row.' :
    status === 'unknown' ? 'Desk availability could not be read. Try again.' : 'Source study');
  if (readBrief) pollBrief(item, poll);
}

// Each resource reports as soon as its own body has been read. Fresh negative
// evidence applies while the other reads are pending. Only a complete poll
// can grant a new automatic handoff.
export function settleDeskFact(order, key, value, retired, accepted) {
  if (admission?.order !== order) return;
  admission[key] = value;
  if (key === 'activity') {
    const live = (value?.live || []).filter(row => {
      const receipt = observations.row(row.item_id);
      return !receipt || receipt.boardOnly || receipt.order <= order;
    });
    deskView = {...deskView, live, retired, accepted};
  }
  deskView.available = false;
  for (const row of $('slot-list').children) projectRowFact(row, admission);
  studySelection();
}
function resetDesk(keep) {
  for (const [clear, id] of checks) {
    if (!keep?.has(id)) clear();
  }
}
function historical() {
  return document.body?.classList.contains('history-mode');
}
function ineligible(item) {
  return deskView.retired.has(item.item_id) || deskView.accepted.has(item.item_id) ||
    deskView.live.some(row => row.item_id === item.item_id) ||
    book.schedules.some(schedule => schedule.id === item.item_id);
}
function rememberStudy(item, control, details) {
  history.replaceState({ ...history.state, rescueStudy: {
    id: item.item_id, control, expanded: details.open,
    query: $('study-search').value, filter, shown,
  } }, '');
}
function restoreStudy() {
  const remembered = globalThis.history?.state?.rescueStudy;
  if (!remembered) return;
  filter = remembered.filter;
  shown = remembered.shown;
  $('study-search').value = remembered.query;
  slots(false, '', remembered);
}
function forgetStudyReturn() {
  if (!globalThis.history?.state?.rescueStudy) return;
  const { rescueStudy, ...otherState } = history.state;
  history.replaceState(otherState, '');
}
function controls(item, details, automatic, row) {
  const group = node('div');
  const check = node('button', 'Check desk availability');
  check.type = 'button';
  check.setAttribute('data-focus', item.item_id);
  check.setAttribute('aria-label', 'Check desk availability for ' + item.item_id);
  const denied = 'No matching open desk row.';
  const failed = 'Desk availability could not be read. Try again.';
  const prior = observations.row(item.item_id)?.kind;
  const terms = automaticOrder && admission.briefResult(item);
  const message = node('p', prior === 'unavailable' || terms === false ? denied :
    prior === 'unknown' || terms === null ? failed : 'Source study');
  message.setAttribute('role', 'status');
  const reserve = node('a', 'Reserve ' + item.item_id + ' at the desk');
  reserve.hidden = true;
  let controller, expiry;
  function clear() {
    checks.delete(clear);
    controller?.abort();
    clearTimeout(expiry);
    withdraw();
  }
  function withdraw(text = 'Source study') {
    if (document.activeElement === reserve) check.focus();
    reserve.removeAttribute('href');
    reserve.hidden = true;
    message.textContent = text;
  }
  const href = desk + '?claim=' + encodeURIComponent(item.item_id);
  function confirm() {
    if (!reserve.hidden) return;
    message.textContent = 'Matching open row confirmed.';
    reserve.href = href;
    reserve.hidden = false;
    checks.set(clear, item.item_id);
    clearTimeout(expiry);
    expiry = setTimeout(clear, 30000);
  }
  rowControls.set(row, {item, withdraw, confirm});
  async function verify(follow) {
    clear();
    if (document.hidden || historical() || ineligible(item)) return;
    const id = item.item_id;
    // Keep the visitor's interest through every outcome of this visit.
    // A later poll still needs its own matching facts to expose the link.
    requested.add(id);
    const order = observations.check(id);
    checks.set(clear, id);
    controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
    message.textContent = 'Reading the desk…';
    const current = controller;
    function observeOtherRows(board) {
      const state = board ? 'unavailable' : 'unknown';
      const refused = new Set();
      for (const other of book.items) {
        if (other.item_id === id || matchesBoard(board, other)) continue;
        if (observations.refuse(other.item_id, order, state)) refused.add(other.item_id);
      }
      for (const row of $('slot-list').children) {
        const control = rowControls.get(row);
        if (!control || !refused.has(control.item.item_id)) continue;
        control.withdraw(board ? denied : failed);
        row.setAttribute('data-state', statusFor(control.item).kind);
      }
      studySelection();
    }
    try {
      const open = await readOpening(item, signal, observeOtherRows);
      if (signal.aborted || !group.isConnected) return;
      if (historical() || ineligible(item) || (admission && !admission.sourceMatches(item))) {
        clear();
        return;
      }
      if (!observations.finish(id, order, open ? 'open' : 'unavailable')) return;
      updateRowState();
      if (!open) {
        message.textContent = denied;
        return;
      }
      if (follow && document.activeElement !== check) {
        clear();
        return;
      }
      if (follow) {
        rememberStudy(item, 'availability', details);
        location.assign(href);
      } else confirm();
    } catch {
      if (current !== controller || current.signal.aborted || !group.isConnected) return;
      if (!observations.finish(id, order, 'unknown')) return;
      updateRowState();
      message.textContent = failed;
    }
  }
  function updateRowState() {
    group.closest('.slot-row').setAttribute('data-state', statusFor(item).kind);
    studySelection();
  }
  check.onclick = () => verify(false);
  reserve.onclick = event => {
    event.preventDefault();
    reserve.focus();
    return verify(true);
  };
  group.append(check, reserve, message);
  if (automatic) queueMicrotask(() => {
    if (group.isConnected && automaticOrder) projectRowFact(row, admission);
  });
  return group;
}
function studySelection() {
  const occupied = new Set([...book.schedules.map(s => s.id), ...deskView.retired, ...deskView.accepted]);
  const studies = book.items.filter(i => Number(i.item_id.slice(1)) > 4 && !occupied.has(i.item_id));
  const query = ($('study-search').value || '').trim().toLowerCase();
  const items = studies.filter(i => (filter === 'All' || i.detail.tier === filter) &&
    (i.item_id + ' ' + i.title).toLowerCase().includes(query));
  $('slot-count').textContent = $('study-search').disabled
    ? 'Study catalogue unavailable. Reload to try again.' : items.length + (items.length === 1 ? ' study listed' : ' studies listed');
  $('open-count').textContent = deskView.available && !$('study-search').disabled
    ? studies.filter(i => statusFor(i).kind === 'open').length + ' open on the desk'
    : 'Live count unavailable';
  return {items, query};
}

function slots(focusNext = false, focusId = '', remembered = null, keep) {
  resetDesk(keep);
  const active = document.activeElement;
  const priorRow = active?.closest?.('.slot-row');
  const oldFocus = priorRow && {
    id: priorRow.id, name: active.tagName, text: active.textContent,
    open: priorRow.querySelector('details').open
  };
  const {items, query} = studySelection();
  if (!keep) {
    $('filters').replaceChildren();
    for (const f of ['All', 'starter', 'standard', 'showcase']) {
      const btn = node('button', cap(f));
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(filter === f));
      btn.onclick = () => {
        filter = f;
        shown = 4;
        slots();
        [...$('filters').children].find(b => b.textContent === cap(f)).focus();
      };
      $('filters').append(btn);
    }
  }
  const previous = $('slot-list').children.length;
  $('slot-list').replaceChildren();
  let next;
  for (const [index,item] of items.slice(0, shown).entries()) {
    const existing = keep?.get(item.item_id);
    if (existing) {
      existing.setAttribute('data-state', statusFor(item).kind);
      $('slot-list').append(existing);
      if (priorRow === existing) next = active;
      continue;
    }
    const row = node('article', undefined, 'slot-row'), img = node('img');
    img.src = './' + item.detail.preview;
    img.alt = 'Collection counters and kitchens for ' + item.title;
    img.loading = 'lazy';
    const status = statusFor(item);
    row.id = 'shift-' + item.item_id;
    row.setAttribute('data-state', status.kind);
    const body = node('div'), effort = item.detail.effort;
    const title = node('h3', item.title);
    title.tabIndex = -1;
    if ((focusNext && index === previous) || item.item_id === focusId) next = title;
    const details = node('details'), needs = node('ul');
    for (const line of item.detail.needs) needs.append(node('li',line));
    const data = node('a', 'Read the shift data');
    data.href = './instances/' + item.spec.instance + '.json';
    data.addEventListener('click', event => {
      if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey)
        rememberStudy(item, 'data', details);
    });
    details.append(node('summary','Targets and shift data'),needs,node('p',effort.why),data);
    body.append(node('div',item.item_id+' / '+item.detail.tier+' / ~'+effort.minutes+' min','slot-meta'),
      title,node('p',item.detail.summary),details);
    const live = deskView.live.find(row => row.item_id === item.item_id);
    const availability = live
      ? node('span', (live.state === 'claimed' ? 'Route in progress' : 'Being checked') + ' · ' + credit(live.handle),'shift-status')
      : controls(item, details, (!query || requested.has(item.item_id)) && !remembered && !observations.row(item.item_id) && status.kind === 'open', row);
    row.append(img,body,availability);
    if (item.item_id === remembered?.id) {
      details.open = remembered.expanded;
      next = remembered.control === 'data' ? data : availability.firstElementChild;
    }
    if (oldFocus?.id === row.id && !focusNext && !focusId && !remembered) {
      details.open = oldFocus.open;
      next = oldFocus.name === 'SUMMARY' ? details.firstElementChild :
        oldFocus.text === data.textContent ? data :
        oldFocus.name === 'H3' ? title : availability.firstElementChild || title;
    }
    $('slot-list').append(row);
  }
  $('more').hidden = shown >= items.length;
  if ((remembered || oldFocus) && !next) next = $('study-search');
  document.dispatchEvent?.(new Event('dispatchrowschange'));
  next?.focus();
}
function statusFor(item) {
  const receipt = observations.row(item.item_id);
  if (receipt && !ineligible(item)) return {kind: receipt.kind === 'pending' ? 'unknown' : receipt.kind};
  if (automaticOrder && !ineligible(item)) {
    const brief = admission.briefResult(item);
    if (brief === false || brief === null) return {kind: brief === false ? 'unavailable' : 'unknown'};
  }
  return slotStatus(
    item,
    deskView.available ? deskView.board : null,
    deskView.live,
    deskView.retired,
    book.schedules,
    deskView.accepted,
  );
}

export const currentBook = () => book;
export const currentShift = () => piece?.id;

export function applyDeskView(nextBook, nextDesk, epoch, order) {
  const previousItems = new Map(book.items.map(item => [item.item_id, item]));
  observations.applyPoll(order);
  nextDesk = {...nextDesk, live: nextDesk.live.filter(row => !observations.row(row.item_id) || observations.row(row.item_id).boardOnly)};
  automaticOrder = epoch === availabilityEpoch && nextDesk.available ? order : undefined;
  if (automaticOrder) Object.assign(admission, {board:nextDesk.board, activity:{live:nextDesk.live}, index:nextBook});
  const selected = piece?.id;
  const filtered = {
    ...nextBook,
    schedules: nextBook.schedules.filter((p) => !nextDesk.retired.has(p.id)),
  };
  const changed = JSON.stringify(filtered) !== JSON.stringify(book);
  book = filtered;
  deskView = nextDesk;
  if (changed) {
    $('study-search').disabled = false;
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
  const rows = [...$('slot-list').children];
  const keep = new Map();
  // An older poll may refresh other rows while a visitor checks this one.
  // Preserve the control itself, including its pending read, focus and expiry.
  for (const row of rows) {
    const id = row.id.slice('shift-'.length);
    const item = book.items.find(i => i.item_id === id);
    if (!item || ineligible(item) || !row.querySelector('button')) continue;
    if (changed && JSON.stringify(item) !== JSON.stringify(previousItems.get(id))) continue;
    if (observations.row(id)) {
      keep.set(id, row);
    }
  }
  slots(false, '', null, keep);
}
async function selectPiece(p) {
  resetDesk();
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
  $('study-search').disabled = true;
}
{
  const pieces = catalogue();
  slots();
  const fromHash = () => book.schedules.find((p) => '#' + p.id === location.hash);
  const openStudyHash = () => {
    const id = location.hash.slice(1);
    if (deskView.retired.has(id) || deskView.accepted.has(id) || !book.items.some(i => i.item_id === id && Number(id.slice(1)) > 4)) return false;
    filter = 'All';
    shown = 4;
    $('study-search').value = id;
    slots(false, id);
    return true;
  };
  const loadHash = async () => {
    leaveDesk();
    const p = fromHash();
    if (p) {
      if (await selectPiece(p)) $('dispatch').scrollIntoView({ block: 'start' });
    } else if (openStudyHash()) {
      ++request;
      pause();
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
  if (!fromHash()) openStudyHash();
  restoreStudy();
  // Keep the return point across repeated Back/Forward traversals until a new
  // interaction in the book supersedes it. Outgoing study links then save their own.
  document.addEventListener('click', forgetStudyReturn, true);
  addEventListener('pageshow', event => { if (event.persisted) restoreStudy(); });
  if (piece && location.hash === '#manifest') $('details').open = true;
  $('cards').addEventListener('click', (e) => {
    const link = e.target.closest('a');
    if (!link) return;
    leaveDesk();
    if (link.hash === location.hash) $('dispatch').scrollIntoView();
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
  $('study-search').oninput = () => { requested.clear(); forgetStudyReturn(); shown = 4; slots(); };
  document.addEventListener('dispatchhistorychange', leaveDesk);
  addEventListener('popstate', leaveDesk);
  addEventListener('blur', leaveDesk);
  addEventListener('focus', leaveDesk);
  addEventListener('pagehide', leaveDesk);
  $('more').onclick = () => {
    shown += 12;
    slots(true);
  };
  new ResizeObserver(redraw).observe($('map'));
  document.addEventListener('visibilitychange', () => {
    leaveDesk();
    if (document.hidden) pause();
  });
}
