// Original synthetic benchmarks. Coordinates are in city blocks of 100 metres.
import { writeFileSync } from 'node:fs';
export const scenarios = [
  [
    'morning-bakery',
    'Morning Bakery',
    25,
    5,
    395,
    'Bakery racks',
    'Morning loaves travel from neighborhood ovens to breakfast rooms.',
  ],
  [
    'school-pantry',
    'School Pantry',
    35,
    6,
    475,
    'School kitchens',
    'Breakfast trays leave school kitchens before the lunch crews arrive.',
  ],
  [
    'midday-grocer',
    'Midday Grocer',
    60,
    10,
    675,
    'Grocer crates',
    'Refrigerated produce leaves grocers during the midday receiving window.',
  ],
  [
    'river-district',
    'River District',
    75,
    12,
    550,
    'Riverside stalls',
    'Dockside stalls supply pantry counters along the river district.',
  ],
  [
    'evening-market',
    'Evening Market',
    100,
    16,
    975,
    'Market baskets',
    'Staggered volunteer starts follow the evening market closing circuit.',
  ],
  [
    'cold-chain-express',
    'Cold Chain Express',
    110,
    18,
    730,
    'Chilled totes',
    'Chilled cases get just 35 minutes between loading and receipt.',
  ],
  [
    'weekend-harvest',
    'Weekend Harvest',
    140,
    20,
    450,
    'Harvest boxes',
    'Produce boxes travel from weekend growers to neighborhood kitchens.',
  ],
  [
    'cross-bridge-rush',
    'Cross Bridge Rush',
    160,
    22,
    835,
    'Wholesale boxes',
    'Wholesale produce moves between the two sides of the bridge district.',
  ],
  [
    'metro-lunch-surge',
    'Metro Lunch Surge',
    200,
    28,
    610,
    'Lunch trays',
    'Lunch counters release prepared trays in overlapping waves.',
  ],
  [
    'full-city-shift',
    'Full City Shift',
    250,
    35,
    540,
    'Mixed donations',
    'A full fleet collects mixed donations across the entire city grid.',
  ],
];
export function makeInstance([id, title, count, fleet, start, commodity, description], seed) {
  const locations = [],
    volunteers = [],
    orders = [];
  const columns = Math.ceil(Math.sqrt(fleet * 2.1));
  for (let i = 0; i < fleet; i++) {
    const x = 2 + (i % columns) * 13 + ((i + seed) % 3);
    const y = 3 + Math.floor(i / columns) * 14 + ((i * 3 + seed) % 5);
    const shift = start + ((i * (id === 'evening-market' ? 9 : 4)) % 46);
    const offset = locations.length;
    for (const [dx, dy, kind, name] of [
      [0, 0, 'home', 'Depot'],
      [1, 2, 'donor', 'Counter'],
      [3, 1, 'donor', 'Hall'],
      [2, 3, 'donor', 'Yard'],
      [7, 5, 'pantry', 'Kitchen'],
      [8, 3, 'pantry', 'Pantry'],
      [5, 7, 'pantry', 'Table'],
    ]) {
      const quarter = (i + seed) % 4;
      const oriented = [
        [dx, dy],
        [8 - dy, dx],
        [8 - dx, 8 - dy],
        [dy, 8 - dx],
      ][quarter];
      locations.push({
        x: x + oriented[0],
        y: y + oriented[1],
        kind,
        name:
          ['Alder', 'Mercer', 'Union', 'Cedar', 'Canal', 'Grove', 'Elm'][i % 7] +
          ' ' +
          name +
          ' ' +
          (i + 1),
      });
    }
    volunteers.push({
      id: 'v' + String(i + 1).padStart(2, '0'),
      home_loc: offset,
      capacity_kg: 45 + (i % 3) * 5,
      shift_window: [shift, shift + 73 + (i % 4) * 3],
    });
    for (let j = i; j < count; j += fleet) {
      const round = Math.floor(j / fleet),
        ix = orders.length;
      orders.push({
        id: 'o' + String(j + 1).padStart(3, '0'),
        pickup_loc: offset + 1 + ((round + i + seed) % 3),
        dropoff_loc: offset + 4 + ((round * 2 + i + Math.floor(round / 3)) % 3),
        weight_kg: 8 + ((j * 7 + round * 3 + seed * 5 + i) % 13),
        pickup_window: [shift + round * 2, shift + 55 + (ix % 11)],
        dropoff_window: [shift + 8 + round, shift + 70 + (ix % 8)],
        service_min: 1 + ((j + seed) % 2),
        max_transit_min:
          id === 'cold-chain-express' ? 35 : id === 'midday-grocer' ? 45 : 38 + (j % 13),
      });
    }
  }
  return {
    id,
    title,
    description,
    commodity,
    locations,
    orders: orders.sort((a, b) => a.id.localeCompare(b.id)),
    volunteers,
  };
}
if (import.meta.main)
  for (const [i, s] of scenarios.entries())
    writeFileSync(
      'instances/' + s[0] + '.json',
      JSON.stringify(makeInstance(s, i), null, 2) + '\n',
    );
