import { travel } from './routing.js';
export const inks = ['#195d54', '#bf5b36', '#526d97', '#946a37', '#82627e', '#527747'];
export function itineraries(city, piece) {
  const byOrder = new Map(city.orders.map((o) => [o.id, o]));
  return piece.routes.map((r, index) => {
    const v = city.volunteers.find((v) => v.id === r.volunteer);
    let loc = v.home_loc,
      time = v.shift_window[0],
      load = 0;
    const events = r.stops.map((s) => {
      const o = byOrder.get(s.order),
        pick = s.action === 'pickup',
        to = pick ? o.pickup_loc : o.dropoff_loc;
      const start = Math.max(s.arrive_min, (pick ? o.pickup_window : o.dropoff_window)[0]);
      const leg = {
        ...s,
        from: loc,
        to,
        leave: s.arrive_min - travel(city, loc, to),
        start,
        end: start + o.service_min,
        loadBefore: load,
      };
      load += o.weight_kg * (pick ? 1 : -1);
      time = leg.end;
      loc = to;
      return { ...leg, loadAfter: load };
    });
    const end = time + travel(city, loc, v.home_loc);
    events.push({
      from: loc,
      to: v.home_loc,
      leave: time,
      arrive_min: end,
      start: end,
      end,
      action: 'return',
      loadBefore: 0,
      loadAfter: 0,
    });
    return {
      v,
      events,
      ink: inks[index % inks.length],
      peak: Math.max(...events.map((e) => e.loadAfter)),
    };
  });
}
export function vehiclePosition(city, route, minute) {
  const e = route.events.find((e) => minute < e.end);
  if (!e) return city.locations[route.v.home_loc];
  const from = city.locations[e.from],
    to = city.locations[e.to],
    dx = to.x - from.x,
    dy = to.y - from.y;
  const progress = Math.max(0, Math.min(Math.abs(dx) + Math.abs(dy), minute - e.leave));
  return {
    x: from.x + Math.sign(dx) * Math.min(progress, Math.abs(dx)),
    y: from.y + Math.sign(dy) * Math.max(0, progress - Math.abs(dx)),
  };
}

export function loadIntervals(route) {
  let start = route.v.shift_window[0];
  return route.events
    .map((event) => {
      const interval = { start, minutes: event.end - start, kg: event.loadBefore };
      start = event.end;
      return interval;
    })
    .filter((interval) => interval.minutes > 0);
}
