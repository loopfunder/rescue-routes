import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { buildAllItems } from '../tools/desk-check/make-items.mjs';
import { greedy } from '../tools/greedy.mjs';
import { evaluate } from '../tools/desk-check/schedule.mjs';
import { thumbnail } from '../tools/make-thumbs.mjs';
const read = path => JSON.parse(readFileSync(path));
test('200 distinct routing problems regenerate with local maps and higher-than-sequential weight floors', () => {
  const items = buildAllItems().slice(33);
  assert.equal(items.length, 200);
  const geometries = new Set();
  for (const [i, item] of items.entries()) {
    assert.equal(item.item_id, 'f' + (101 + i));
    assert.deepEqual(read('desk/items/' + item.item_id + '.json'), item);
    const city = read('instances/' + item.spec.instance + '.json');
    // Sorted within-district distances ignore names, index order, rotations and translations.
    const shapes = city.volunteers.map(v => {
      const sites = city.locations.slice(v.home_loc, v.home_loc + 7);
      return sites.flatMap((a, j) => sites.slice(j+1).map(b => Math.abs(a.x-b.x)+Math.abs(a.y-b.y))).sort((a,b)=>a-b).join(',');
    }).sort().join('/');
    assert.ok(!geometries.has(shapes), city.id);
    geometries.add(shapes);
    const baseline = evaluate({id:item.item_id, title:'Reference', notes:'Sequential.', instance:city.id, routes:greedy(city)},city).stats;
    assert.ok(item.spec.min_rescued_kg > baseline.kg);
    assert.ok(item.spec.max_drive_min < baseline.drive);
    assert.equal(readFileSync(item.detail.preview, 'utf8'), thumbnail(city,item,null)+'\n');
  }
});
test('the desk reader requires matching open board and brief before exposing a reservation', async () => {
  assert.ok(existsSync('src/desk-state.js'));
  const { matchesBoard, matchesBrief } = await import('../src/desk-state.js');
  const item = read('desk/items/f005.json');
  const row = Object.fromEntries(['item_id','title','slot_path','points','check_kind','detail'].map(k=>[k,item[k]]));
  row.state = 'open';
  const board = {project:{slug:'rescue-routes',state:'open'},items:[row]};
  assert.ok(matchesBoard(board,item));
  assert.ok(!matchesBoard({...board,items:[row,row]},item));
  for (const change of [{state:'claimed'},{points:0},{detail:{...row.detail,summary:'Changed'}}])
    assert.ok(!matchesBoard({...board,items:[{...row,...change}]},item));
  const brief = 'Title: '+item.title+'\nFile: '+item.slot_path+'\nItem: f005 (1 points, merged automatically when the check passes, state open)\n\nAcceptance:\n'+item.acceptance+'\n\nBrief:\n'+item.brief+'\n\nNotes:\n(none)';
  assert.ok(matchesBrief(brief,item));
  assert.ok(!matchesBrief(brief.replace(item.title,'Old title'),item));
  assert.ok(!matchesBrief(brief.replace('state open','state reserved'),item));
});
test('unfilled city-study previews draw each requested donor/pantry pair with its order count', () => {
  for (const item of buildAllItems().slice(33)) {
    const city = read('instances/' + item.spec.instance + '.json');
    const pairs = new Map();
    for (const order of city.orders) {
      const key = order.pickup_loc + '-' + order.dropoff_loc;
      pairs.set(key,(pairs.get(key) ?? 0)+1);
    }
    const svg = thumbnail(city,item,null);
    const depicted = [...svg.matchAll(/data-pair="([\d-]+)" data-orders="(\d+)"/g)].map(m=>[m[1],Number(m[2])]);
    assert.equal(depicted.length,pairs.size,item.item_id);
    assert.deepEqual(new Map(depicted),pairs);
  }
});

test('row observations order explicit checks and polls independently across the catalogue', async () => {
  const { availabilityOrder } = await import('../src/desk-state.js');
  const order = availabilityOrder();
  const oldPoll = order.startPoll();
  const check = order.check('f005');
  assert.equal(order.finish('f005', check, 'unavailable'), true);
  order.applyPoll(oldPoll);
  assert.equal(order.row('f005').kind, 'unavailable');
  assert.equal(order.row('f006'), undefined);

  const latest = order.check('f005');
  const overlapping = order.startPoll();
  assert.equal(order.finish('f005', check, 'open'), false);
  assert.equal(order.finish('f005', latest, 'open'), false);
  order.applyPoll(overlapping);
  assert.equal(order.row('f005'), undefined);

  const lateBrief = order.check('f006');
  order.applyPoll(order.startPoll());
  assert.equal(order.row('f005'), undefined);
  assert.equal(order.finish('f006', lateBrief, 'open'), false);
  const hidden = order.check('f005');
  order.clear();
  assert.equal(order.finish('f005', hidden, 'open'), false);
});

for (const [description, result] of [
  ['matching brief', 'open'],
  ['refused row', 'unavailable'],
  ['service failure', 'unknown'],
]) {
  test('a late ' + description + ' cannot outrank a later board dispatch', async () => {
    const {availabilityOrder} = await import('../src/desk-state.js');
    const observations = availabilityOrder();
    const early = observations.check('f005');
    const poll = observations.startPoll();
    const neighbor = observations.check('f006');
    assert.equal(observations.finish('f005', early, result), false);
    assert.equal(observations.finish('f006', neighbor, result), true);
    observations.applyPoll(poll);
    assert.equal(observations.row('f005'), undefined);
    assert.equal(observations.row('f006').kind, result);

    const reopened = observations.check('f005');
    assert.equal(observations.finish('f005', reopened, 'open'), true);
    assert.equal(observations.row('f005').kind, 'open');
  });
}

test('poll admission combines independent facts and a brief from this read only', async () => {
  const {pollAdmission} = await import('../src/desk-state.js');
  const item = read('desk/items/f005.json');
  const board = {project:{slug:'rescue-routes',state:'open'}, items:[{...item,state:'open'}]};
  const poll = pollAdmission();
  assert.equal(poll.status(item), 'pending');
  poll.board = board;
  const text = 'Title: '+item.title+'\nFile: '+item.slot_path+'\nItem: f005 ('+item.points+
    ' points, merged automatically when the check passes, state open)\n\nAcceptance:\n'+item.acceptance+'\n\nBrief:\n'+item.brief;
  poll.briefs.set(item.item_id, text);
  assert.equal(poll.status(item), 'pending');
  poll.activity = {live:[]};
  poll.index = {items:[item],schedules:[]};
  assert.equal(poll.status(item), 'confirmed');
  const revised = {...item, acceptance:item.acceptance+' New requirement.'};
  poll.index = {items:[revised], schedules:[]};
  assert.equal(poll.status(revised), 'unavailable');
  poll.index = {items:[item], schedules:[]};
  poll.briefs.set(item.item_id, 'Other terms');
  assert.equal(poll.status(item), 'unavailable');
  poll.briefs.set(item.item_id, null);
  assert.equal(poll.status(item), 'unknown');
  poll.briefs.clear();
  assert.equal(poll.status(item), 'eligible');
  poll.activity = undefined;
  poll.board = {...board, items:[]};
  assert.equal(poll.status(item), 'unavailable');
  poll.board = undefined;
  poll.activity = {live:[{item_id:item.item_id}]};
  assert.equal(poll.status(item), 'unavailable');
  poll.activity = null;
  assert.equal(poll.status(item), 'unknown');
});

test('automatic brief reads share a rolling minute budget across refresh and pagination', async () => {
  const {briefBudget} = await import('../src/desk-state.js');
  const take = briefBudget();
  for (let i=0; i<32; i++) assert.equal(take(100), true);
  assert.equal(take(100), false);
  assert.equal(take(60099), false);
  assert.equal(take(60100), true);
});

test('a newer full-board refusal invalidates the adjacent row but cannot overwrite a later check', async () => {
  const {availabilityOrder} = await import('../src/desk-state.js');
  const sequence = availabilityOrder();
  const first = sequence.check('f006');
  assert.ok(sequence.finish('f006', first, 'open'));
  const second = sequence.check('f005');
  assert.ok(sequence.refuse('f006', second, 'unavailable'));
  assert.equal(sequence.finish('f006', first, 'open'), false);
  const latest = sequence.check('f006');
  assert.equal(sequence.refuse('f006', second, 'unknown'), false);
  assert.ok(sequence.finish('f006', latest, 'open'));
  assert.equal(sequence.row('f006').kind, 'open');
});

test('each poll reconciles the same four facts regardless of arrival order', async () => {
  const {pollAdmission} = await import('../src/desk-state.js');
  const item = read('desk/items/f005.json');
  const text = 'Title: '+item.title+'\nFile: '+item.slot_path+'\nItem: f005 ('+item.points+
    ' points, merged automatically when the check passes, state open)\n\nAcceptance:\n'+item.acceptance+'\n\nBrief:\n'+item.brief;
  const matching = {
    index: {items:[item],schedules:[]},
    board: {project:{slug:'rescue-routes',state:'open'},items:[{...item,state:'open'}]},
    activity: {live:[]},
    brief: text,
  };
  function permutations(keys) {
    return keys.length ? keys.flatMap(key =>
      permutations(keys.filter(other => other !== key)).map(tail => [key, ...tail])) : [[]];
  }
  for (const [different, value, expected] of [
    ['brief', 'changed', 'unavailable'], ['brief', null, 'unknown'],
    ['board', {...matching.board,items:[]}, 'unavailable'], ['board', null, 'unknown'],
    ['activity', {live:[{item_id:'f005'}]}, 'unavailable'], ['activity', null, 'unknown'],
    ['index', {...matching.index,items:[{...item,points:7}]}, 'unavailable'], ['index', null, 'unknown'],
  ]) {
    for (const order of permutations(Object.keys(matching))) {
      for (const changed of [true, false]) {
        const poll = pollAdmission();
        for (const key of order) {
          const fact = changed && key === different ? value : matching[key];
          if (key === 'brief') poll.briefs.set(item.item_id, fact);
          else poll[key] = fact;
          const decision = poll.decision(item, true);
          assert.equal(decision.offer, !changed && key === order.at(-1));
          assert.equal(poll.decision(item, false).offer, false);
          if (poll.briefs.has(item.item_id)) assert.equal(decision.readBrief, false);
        }
        assert.equal(poll.status(item), changed ? expected : 'confirmed');
      }
    }
  }
});
