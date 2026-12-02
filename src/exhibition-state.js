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

export function historyFrames(published, rows) {
  const current = new Set(published.map((p) => p.id));
  const events = [];
  const dated = new Set();
  for (const row of rows) {
    const { item_id: id, accepted_at: start, removed_at: end } = row;
    if (!slotId.test(id) || !Number.isFinite(Date.parse(start))) continue;
    const removed = Number.isFinite(Date.parse(end)) && Date.parse(end) >= Date.parse(start);
    if (!removed && !current.has(id)) continue;
    const data = { id, title: row.title, handle: credit(row.handle), archived: removed, start };
    events.push({ ...data, at: start, kind: 'accepted' });
    dated.add(id);
    if (removed) events.push({ ...data, at: end, kind: 'removed' });
  }
  events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id.localeCompare(b.id));
  const undated = [...current].filter((id) => !dated.has(id));
  const frames = [{ kind: 'start', ids: [], archives: [] }];
  if (undated.length) frames.push({ kind: 'published', ids: undated, archives: [] });
  const ids = new Set(undated);
  const occupants = new Map();
  const archives = new Map();
  for (const event of events) {
    if (event.kind === 'accepted') {
      occupants.set(event.id, event.start);
      ids.add(event.id);
      if (event.archived) archives.set(event.id, event);
      else archives.delete(event.id);
    } else if (occupants.get(event.id) === event.start) {
      ids.delete(event.id);
      archives.delete(event.id);
    }
    frames.push({ ...event, ids: [...ids], archives: [...archives.values()] });
  }
  if (archives.size || current.size !== ids.size || [...current].some((id) => !ids.has(id))) {
    frames.push({ kind: 'published', ids: [...current], archives: [] });
  }
  return frames;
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
