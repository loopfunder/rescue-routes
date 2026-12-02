// Reference dispatcher. Each volunteer completes one donation before choosing another.
import { travel } from '../src/routing.js';
export function greedy(city) {
  const remaining = new Map(city.orders.map((o) => [o.id, o])),
    routes = [];
  for (const v of city.volunteers) {
    let loc = v.home_loc,
      time = v.shift_window[0];
    const stops = [];
    while (remaining.size) {
      let best;
      for (const o of remaining.values()) {
        if (o.weight_kg > v.capacity_kg) continue;
        const leg = travel(city, loc, o.pickup_loc),
          pickup = time + leg;
        const depart = Math.max(pickup, o.pickup_window[0]) + o.service_min;
        const drop = depart + travel(city, o.pickup_loc, o.dropoff_loc);
        const start = Math.max(drop, o.dropoff_window[0]),
          end = start + o.service_min;
        if (
          pickup > o.pickup_window[1] ||
          drop > o.dropoff_window[1] ||
          start - depart > o.max_transit_min ||
          end + travel(city, o.dropoff_loc, v.home_loc) > v.shift_window[1]
        )
          continue;
        if (!best || leg < best.leg || (leg === best.leg && o.id < best.o.id))
          best = { o, leg, pickup, drop, end };
      }
      if (!best) break;
      const { o, pickup, drop, end } = best;
      stops.push(
        { order: o.id, action: 'pickup', arrive_min: pickup },
        { order: o.id, action: 'dropoff', arrive_min: drop },
      );
      loc = o.dropoff_loc;
      time = end;
      remaining.delete(o.id);
    }
    if (stops.length) routes.push({ volunteer: v.id, stops });
  }
  return routes;
}
