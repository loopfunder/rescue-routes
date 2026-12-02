export function tinyCity() {
  const order = (id, w) => ({
    id,
    weight_kg: w,
    pickup_loc: 1,
    dropoff_loc: 2,
    service_min: 1,
    pickup_window: [360, 390],
    dropoff_window: [360, 400],
    max_transit_min: 15,
  });
  return {
    id: 'tiny',
    locations: [
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 2 },
    ],
    volunteers: ['v01', 'v02'].map((id) => ({
      id,
      home_loc: 0,
      shift_window: [360, 420],
      capacity_kg: 12,
    })),
    orders: [order('o001', 5), order('o002', 7)],
  };
}
export function sample(id = 'f002', volunteer = 'v01') {
  return {
    id,
    instance: 'tiny',
    title: 'Market pair',
    notes: `Pool order o002 with o001 on volunteer ${volunteer}.`,
    routes: [
      {
        volunteer,
        stops: [
          { order: 'o001', action: 'pickup', arrive_min: 362 },
          { order: 'o002', action: 'pickup', arrive_min: 363 },
          { order: 'o001', action: 'dropoff', arrive_min: 366 },
          { order: 'o002', action: 'dropoff', arrive_min: 367 },
        ],
      },
    ],
  };
}
export const spec = {
  instance: 'tiny',
  tier: 'starter',
  min_rescued_kg: 1,
  min_orders: 1,
  min_volunteers: 1,
  min_pooled: 0,
  min_slack: 0,
  max_drive_min: 20,
  min_distance_pct: 12,
  return_home: true,
};
