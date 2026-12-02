const endpoint = 'https://loopfunder.com/api/desk?project=rescue-routes&action=';

function equal(a,b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a)!==Array.isArray(b)) return false;
  const keys=Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k=>Object.hasOwn(b,k) && equal(a[k],b[k]));
}
export function matchesBoard(board,item) {
  if (board?.project?.slug!=='rescue-routes' || board.project.state!=='open' || !Array.isArray(board.items)) return false;
  const matches=board.items.filter(row=>row?.item_id===item.item_id);
  if (matches.length!==1 || matches[0].state!=='open' || Number(matches[0].live_agents ?? 0)!==0) return false;
  return ['title','slot_path','check_kind','points','detail'].every(key=>equal(item[key],matches[0][key]));
}
export function matchesBrief(text,item) {
  const fields='Title: '+item.title+'\nFile: '+item.slot_path+'\nItem: '+item.item_id+
    ' ('+item.points+' points, merged automatically when the check passes, state open)\n\nAcceptance:\n'+
    item.acceptance+'\n\nBrief:\n'+item.brief;
  const body=text.replaceAll('\r\n','\n').split('\n\nNotes:\n')[0];
  return body.slice(body.indexOf('Title: '))===fields;
}
export async function readOpening(item,signal,observeBoard) {
  const options={cache:'no-store',credentials:'omit',signal};
  let data;
  try {
    const board = await fetch(endpoint + 'board', options);
    if (!board.ok) throw Error('Desk unavailable');
    data = await board.json();
    if (data?.project?.slug !== 'rescue-routes' || !Array.isArray(data.items)) data = null;
  } catch (error) {
    if (!signal.aborted) observeBoard?.(null);
    throw error;
  }
  if (signal.aborted) return false;
  observeBoard?.(data);
  if (!data) throw Error('Desk unavailable');
  if (!matchesBoard(data,item)) return false;
  return readBrief(item, signal);
}
export async function readBrief(item, signal) {
  return matchesBrief(await readBriefText(item.item_id, signal), item);
}
export async function readBriefText(id, signal) {
  const options = {cache:'no-store', credentials:'omit', signal};
  const brief = await fetch(endpoint + 'brief&item=' + encodeURIComponent(id), options);
  if (!brief.ok) throw Error('Brief unavailable');
  return brief.text();
}

// A brief inherits its board's dispatch order, including while a poll waits
// for activity. Only explicit checks override individual rows of the board.
export function availabilityOrder() {
  let sequence = 0;
  let latestPoll = 0;
  const rows = new Map();
  return {
    startPoll() {
      latestPoll = ++sequence;
      return latestPoll;
    },
    check(id) {
      const order = ++sequence;
      rows.set(id, {order, kind: 'pending'});
      return order;
    },
    finish(id, order, kind) {
      const newest = Math.max(latestPoll, rows.get(id)?.order ?? 0);
      if (order !== newest) return false;
      if (order > latestPoll) rows.set(id, {order, kind});
      return true;
    },
    refuse(id, order, kind) {
      if (order < latestPoll || order < (rows.get(id)?.order ?? 0)) return false;
      rows.set(id, {order, kind, boardOnly:true});
      return true;
    },
    applyPoll(order) {
      for (const [id, receipt] of rows) {
        if (receipt.order <= order) rows.delete(id);
      }
    },
    row: id => rows.get(id),
    clear() {
      latestPoll = ++sequence;
      rows.clear();
    },
  };
}

// Undefined means in flight. Null means the read settled without usable facts.
// A board describes openings. A named handoff also needs this poll's brief.
export function pollAdmission() {
  return {
    board: undefined, activity: undefined, index: undefined, briefs: new Map(),
    briefResult(item) {
      const body = this.briefs.get(item.item_id);
      return typeof body === 'string' ? matchesBrief(body, item) : body;
    },
    sourceMatches(item) {
      return this.index === undefined || Boolean(this.index &&
        !this.index.schedules.some(schedule => schedule.id === item.item_id) &&
        equal(item, this.index.items.find(row => row.item_id === item.item_id)));
    },
    decision(item, interested) {
      const status = this.status(item);
      const readBrief = interested && Boolean(this.board) && !this.briefs.has(item.item_id) &&
        (status === 'pending' || status === 'eligible');
      return {status, readBrief, offer: interested && status === 'confirmed'};
    },
    status(item) {
      const id = item.item_id;
      const brief = this.briefResult(item);
      if (this.activity === null || this.board === null || this.index === null) return 'unknown';
      if ((this.board && !matchesBoard(this.board, item)) ||
          this.activity?.live.some(row => row.item_id === id) ||
          !this.sourceMatches(item) ||
          brief === false) return 'unavailable';
      if (brief === null) return 'unknown';
      if (!this.board || !this.activity || !this.index) return 'pending';
      return brief === true ? 'confirmed' : 'eligible';
    },
  };
}

// The public desk shares 60 requests/minute per IP. Leave room for the poll,
// timeline, presence and user-initiated board/brief checks.
export function briefBudget() {
  const reads = [];
  return (now = Date.now()) => {
    while (reads.length && now - reads[0] >= 60000) reads.shift();
    if (reads.length >= 32) return false;
    reads.push(now);
    return true;
  };
}
