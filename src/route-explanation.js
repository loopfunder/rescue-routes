import { clockLabel, travel } from './routing.js';

// These exact notes belong to reserved slots. Each selects evidence that must
// still exist in the replay. Open slots always use the statement grammar.
const seedNotes = new Map([
  ['f001', ['Pairs morning collections before the ovens turn over. Short neighborhood loops keep the bread close to its breakfast room.',
    'Pool order o011 with o016 on volunteer v01.']],
  ['f002', ['Groups refrigerated grocery cases on the same run. The last pantry receives each crate inside its 45-minute transit window.',
    'Pool order o001 with o041 on volunteer v01.']],
  ['f003', ['Staggered depot departures follow the closing stalls. Each volunteer keeps their own orders from pickup through delivery.',
    'Stagger departures between drivers.']],
]);

function pooledPickup(routes, pickup, carried, volunteer) {
  const route = routes.find(({ v }) => v.id === volunteer);
  const aboard = new Set();
  for (const event of route?.events ?? []) {
    if (event.action === 'pickup') {
      if (event.order === pickup && aboard.has(carried))
        return `${route.v.id.toUpperCase()} collects ${event.order} with ${carried} still aboard. The load reaches ${event.loadAfter} kg.`;
      aboard.add(event.order);
    } else aboard.delete(event.order);
  }
  throw Error(`notes need ${carried} aboard ${volunteer} when collecting ${pickup}`);
}

export function routeExplanation(notes, routes, city, slotId) {
  const seed = seedNotes.get(slotId);
  const statement = seed && notes === seed[0] ? seed[1] : notes;
  if (typeof statement !== 'string' || statement.length > 280 || /[^A-Za-z0-9 .]/.test(statement))
    throw Error('notes need a complete route statement of at most 280 ASCII characters');
  const text = statement.toLowerCase().replace(/ +/g, ' ').replace(/\.$/, '');

  const pair = /^pool order (o\d{3}) with (o\d{3}) on volunteer (v\d{2})$/.exec(text);
  if (pair) return pooledPickup(routes, pair[1], pair[2], pair[3]);

  const endpoint = /^(start|finish) with (o\d{3}) on volunteer (v\d{2})$/.exec(text);
  if (endpoint) {
    const [, action, order, volunteer] = endpoint;
    const start = action === 'start';
    const route = routes.find(({ v }) => v.id === volunteer);
    // The replay appends a drive home after the last service stop.
    const event = route?.events.at(start ? 0 : -2);
    if (event?.order !== order || event.action !== (start ? 'pickup' : 'dropoff'))
      throw Error(`notes need an actual ${action} order: ${volunteer} must ${action} with ${order}`);
    return `${route.v.id.toUpperCase()} ${start ? 'starts' : 'finishes'} with ${event.order}. ${start ? 'Pickup' : 'Delivery'} service begins at ${clockLabel(event.start)}.`;
  }

  if (text === 'stagger departures between drivers') {
    const first = routes[0];
    const leave = first.events[0].leave;
    const second = routes.find(({ events }) => events[0].leave !== leave);
    if (!second) throw Error('notes describe staggered departures but all volunteers leave at the same minute');
    return `${first.v.id.toUpperCase()} leaves at ${clockLabel(leave)} and ${second.v.id.toUpperCase()} leaves at ${clockLabel(second.events[0].leave)}.`;
  }
  if (text === 'delivery at the depot') {
    for (const { v, events } of routes) {
      const pickups = new Map();
      for (const e of events) {
        if (e.action === 'pickup') pickups.set(e.order, e.to);
        if (e.action === 'dropoff' && !travel(city, e.to, v.home_loc) && travel(city, pickups.get(e.order), e.to))
          return `${v.id.toUpperCase()} delivers ${e.order} at the home depot at ${clockLabel(e.start)}.`;
      }
    }
    throw Error('notes describe a depot delivery but no volunteer brings a donation home from another address');
  }
  const { v, events } = routes[0];
  throw Error(`notes need one complete route statement. For this route use "Start with ${events[0].order} on volunteer ${v.id}."`);
}
