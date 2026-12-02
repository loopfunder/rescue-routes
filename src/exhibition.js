import { availabilityEpoch, startBoardRead, settleDeskFact, applyDeskView, currentBook, currentShift, mapPoint, noteCountBoard, pause, renderCount, screenPoint } from './main.js';
import { credit, mergeHistory, publicEvents, slotId, updateRetirements } from './exhibition-state.js';
import { bookHistory } from './book-history.js';
import { connectVisitors } from './visitors.js';

const endpoint = 'https://loopfunder.com/api/desk?action=';
const desk = (action) => endpoint + action + '&project=rescue-routes';
const $ = (id) => document.getElementById(id);
async function get(url, signal = AbortSignal.timeout(8000)) {
  const response = await fetch(url, { credentials: 'omit', cache: 'no-store', signal });
  if (!response.ok) throw Error('Read unavailable');
  return response.json();
}
const records = new Map();
let historyRows = [];
const history = get(desk('timeline'))
  .then((data) => {
    if (data?.project !== 'rescue-routes' || !Array.isArray(data.items)) return null;
    historyRows = data.items;
    for (const r of data.items) {
      updateRetirements(records, [
        { item_id: r.item_id, kind: 'accepted', at: r.accepted_at },
        { item_id: r.item_id, kind: 'removed', at: r.removed_at },
      ]);
    }
    return data;
  })
  .catch(() => null);
const leavePresence = connectVisitors({ currentShift, mapPoint, screenPoint });
const redrawHistory = bookHistory({
  currentBook,
  pause,
  leavePresence,
  timeline: history,
  getRows: () => historyRows,
  renderCount,
});
let source = currentBook(),
  timer,
  running,
  delay = 15000,
  previousIds;
let lastStrip = '';
function relative(at) {
  const age = Math.max(0, Math.floor((Date.now() - Date.parse(at)) / 60000));
  if (!Number.isFinite(age)) return '';
  if (age < 1) return 'just now';
  if (age < 60) return age + ' min ago';
  if (age < 1440) return Math.floor(age / 60) + ' hr ago';
  return Math.floor(age / 1440) + ' days ago';
}
function strip(activity, live, retired) {
  const schedules = currentBook()?.schedules || [];
  const arrivals = new Map();
  const events = publicEvents(activity?.events, historyRows).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  for (const e of events) {
    if (e.kind === 'accepted' && !retired.has(e.item_id)) arrivals.set(e.item_id, e);
  }
  const lines = live.map((row) =>
    [
      row.item_id.toUpperCase(),
      row.title,
      row.state === 'claimed' ? 'Planning a route' : 'Being checked (' + row.state + ')',
      credit(row.handle),
      relative(row.since),
    ]
      .filter(Boolean)
      .join(' · '),
  );
  for (const e of [...arrivals.values()]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 3)) {
    const p = schedules.find((s) => s.id === e.item_id);
    lines.push(
      p
        ? p.id.toUpperCase() +
            ' · ' +
            p.title +
            ' · Scheduled by ' +
            credit(p.author) +
            ' · ' +
            relative(e.at)
        : e.item_id.toUpperCase() + ' · Accepted, awaiting publication · ' + relative(e.at),
    );
  }
  if (!live.length)
    lines.unshift(
      activity
        ? 'No shifts in progress.'
        : 'Live activity unavailable. Showing the published dispatch book.',
    );
  // Only announce changes to the strip. Identical poll responses don't clear focus
  // or cause a screen reader to repeat all the entries.
  const signature = JSON.stringify(lines);
  if (signature !== lastStrip) {
    const list = document.createElement('ul');
    for (const line of lines) {
      const li = document.createElement('li');
      li.textContent = line;
      list.append(li);
    }
    $('desk-updates').replaceChildren(list);
    lastStrip = signature;
  }
}
async function poll() {
  clearTimeout(timer);
  running?.abort();
  if (document.hidden) return;
  const epoch = availabilityEpoch;
  const order = startBoardRead();
  const controller = new AbortController();
  running = controller;
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
  const current = () => !controller.signal.aborted && !document.hidden;
  const read = url => get(url, signal).catch(() => null);
  let activity, validBoard, index;
  let retired, accepted, live;
  function updateActivity() {
    historyRows = mergeHistory(historyRows, activity?.events || []);
    retired = updateRetirements(records, activity?.events || []);
    accepted = new Set([...records].filter(([, row]) => row.kind === 'accepted').map(([id]) => id));
    live = (activity?.live || []).filter(row =>
      slotId.test(row?.item_id) && !retired.has(row.item_id) &&
      ['claimed', 'submitted', 'checked', 'agreeing'].includes(row.state));
    settleDeskFact(order, 'activity', activity && {live}, retired, accepted);
    strip(activity, live, retired);
  }
  await Promise.all([
    read(desk('activity')).then(feed => {
      if (!current()) return;
      activity = Array.isArray(feed?.events) && Array.isArray(feed.live) ? feed : null;
      updateActivity();
    }),
    read(desk('board')).then(board => {
      if (!current()) return;
      validBoard = board?.project?.slug === 'rescue-routes' && Array.isArray(board.items) ? board : null;
      settleDeskFact(order, 'board', validBoard);
      noteCountBoard(validBoard);
    }),
    read('./schedules/index.json').then(data => {
      if (!current()) return;
      index = Array.isArray(data?.schedules) && Array.isArray(data.items) ? data : null;
      settleDeskFact(order, 'index', index);
      if (index) source = index;
    }),
    history,
  ]);
  if (!current()) return;
  // Include historical retirements even when the first timeline arrived last.
  updateActivity();
  if (source) {
    applyDeskView(source, {
      board: validBoard, live, retired, accepted,
      available: Boolean(index && validBoard && activity),
    }, epoch, order);
    const ids = new Set(currentBook().schedules.map((s) => s.id));
    for (const card of $('cards').children) {
      if (previousIds && !previousIds.has(card.hash.slice(1))) card.classList.add('arrived');
    }
    previousIds = ids;
    redrawHistory();
  }
  delay = activity && validBoard ? 15000 : Math.min(120000, delay * 2);
  timer = setTimeout(poll, delay);
}
document.addEventListener('visibilitychange', poll);
addEventListener('pagehide', () => {
  clearTimeout(timer);
  running?.abort();
});
addEventListener('pageshow', (e) => {
  if (e.persisted) poll();
});
poll();
