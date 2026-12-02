import { matchesBoard } from './desk-state.js';

export const slotId = /^f\d{3}$/;
const inFlight = new Set(['claimed', 'submitted', 'checked', 'agreeing']);

export function credit(handle) {
  if (!handle || handle === 'unknown' || handle === 'Loopfunder') return handle || 'unknown';
  return /^[~@]/.test(handle) ? handle : '@' + handle;
}

export function updateRetirements(records, events) {
  for (const { item_id, kind, at } of events) {
    const ms = Date.parse(at);
    if (!slotId.test(item_id) || !['removed', 'accepted'].includes(kind) || !Number.isFinite(ms))
      continue;
    if (!records.has(item_id) || ms >= records.get(item_id).ms) records.set(item_id, { kind, ms });
  }
  const retired = new Set(['f004']);
  for (const [id, row] of records) if (row.kind === 'removed') retired.add(id);
  return retired;
}

export function slotStatus(item, board, live, retired, published, accepted = new Set()) {
  const id = item.item_id;
  if (retired.has(id)) return { kind: 'retired' };
  if (published.some((schedule) => schedule.id === id)) return { kind: 'published' };
  if (accepted.has(id)) return { kind: 'accepted' };
  const active = live.find((row) => row.item_id === id && inFlight.has(row.state));
  if (active) return { kind: active.state, handle: credit(active.handle) };
  if (matchesBoard(board, item)) return { kind: 'open' };
  return { kind: board ? 'unavailable' : 'unknown' };
}

// The public replay shows arrivals only. A removed schedule never appears in it,
// and a refill of its slot arrives like any other schedule.
export function historyFrames(published, rows) {
  const current = new Set(published.map((p) => p.id));
  const events = [];
  const dated = new Set();
  for (const row of rows) {
    const { item_id: id, accepted_at: start, removed_at: end } = row;
    if (!slotId.test(id) || !Number.isFinite(Date.parse(start))) continue;
    if (Number.isFinite(Date.parse(end)) || !current.has(id)) continue;
    events.push({ id, title: row.title, handle: credit(row.handle), start, at: start, kind: 'accepted' });
    dated.add(id);
  }
  events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id));
  const undated = [...current].filter((id) => !dated.has(id));
  const frames = [{ kind: 'start', ids: [], archives: [] }];
  if (undated.length) frames.push({ kind: 'published', ids: undated, archives: [] });
  const ids = new Set(undated);
  for (const event of events) {
    ids.add(event.id);
    frames.push({ ...event, ids: [...ids], archives: [] });
  }
  if (current.size !== ids.size || [...current].some((id) => !ids.has(id))) {
    frames.push({ kind: 'published', ids: [...current], archives: [] });
  }
  return frames;
}

// Desk events fit for the public feed: no removal events, and nothing from a
// removed occupant of a slot (anything at or before that slot's latest removal).
export function publicEvents(events, rows = []) {
  const cut = new Map();
  const note = (id, at) => {
    const ms = Date.parse(at);
    if (Number.isFinite(ms) && !(cut.get(id) >= ms)) cut.set(id, ms);
  };
  for (const e of events || []) if (e?.kind === 'removed') note(e.item_id, e.at);
  for (const r of rows || []) if (r?.removed_at) note(r.item_id, r.removed_at);
  return (events || []).filter(
    (e) => e && e.kind !== 'removed' && !(Date.parse(e.at) <= (cut.get(e.item_id) ?? -Infinity)),
  );
}

// One count line. Built schedules split into founding pieces (in the book but
// not desk tickets) and contributors' pieces (merged desk tickets). Open and
// ticket numbers come only from the desk board read; without it, local data
// gives the built part and no open or ticket numbers.
export function countLine(schedules, board) {
  const tickets =
    board?.project?.slug === 'rescue-routes' && Array.isArray(board.items)
      ? new Set(board.items.map((row) => row?.item_id))
      : null;
  const merged = Number(board?.counters?.merged);
  const open = Number(board?.counters?.open);
  const desk = Boolean(tickets) && Number.isInteger(merged) && Number.isInteger(open);
  const founding = schedules.filter((s) =>
    desk ? !tickets.has(s.id) : Number(String(s.id).slice(1)) <= 4,
  ).length;
  const contributed = desk ? merged : schedules.length - founding;
  const built = founding + contributed;
  const line =
    built + (built === 1 ? ' schedule' : ' schedules') + ' built: ' + founding + ' founding, ' +
    contributed + ' by contributors';
  return desk ? line + ' · ' + open + ' open of ' + tickets.size + ' tickets' : line;
}

export function mergeHistory(rows, events) {
  const merged = [...rows];
  const ordered = events
    .filter((e) => slotId.test(e?.item_id) && Number.isFinite(Date.parse(e.at)))
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  for (const e of ordered) {
    if (e.kind === 'accepted') {
      if (
        merged.some(
          (r) => r.item_id === e.item_id && Date.parse(r.accepted_at) === Date.parse(e.at),
        )
      )
        continue;
      merged.push({
        item_id: e.item_id,
        title: e.title,
        handle: e.handle,
        accepted_at: e.at,
        removed_at: null,
      });
    }
    if (e.kind === 'removed') {
      const owner = merged
        .filter((r) => r.item_id === e.item_id && Date.parse(r.accepted_at) <= Date.parse(e.at))
        .sort((a, b) => Date.parse(b.accepted_at) - Date.parse(a.accepted_at))[0];
      if (owner && !owner.removed_at)
        merged[merged.indexOf(owner)] = { ...owner, removed_at: e.at };
    }
  }
  return merged;
}
