import { writeFileSync } from 'node:fs';
import { makeInstance, scenarios } from '../make-instances.mjs';
import { study } from '../studies.mjs';
import { greedy } from '../greedy.mjs';
import { evaluate } from './schedule.mjs';

const names = ['starter', 'standard', 'showcase'];
// Fixed attainable showcase targets after multi-start neighborhood batching.
// Each pair is a weight floor and closed-tour driving ceiling.
const showcase = [
  [344, 250],
  [455, 297],
  [800, 522],
  [947, 614],
  [1260, 810],
  [1400, 934],
  [1499, 1014],
  [1826, 1166],
  [2334, 1455],
  [2890, 1797],
];
export function buildAllItems() {
  const shifts = scenarios.map((scenario, i) => {
    const city = makeInstance(scenario, i);
    const { stats } = evaluate(
      {
        id: 'f001',
        title: 'Reference',
        notes: 'Sequential pickup and delivery.',
        instance: city.id,
        routes: greedy(city),
      },
      city,
    );
    return { city, stats };
  });
  const originals = Array.from({ length: 33 }, (_, i) => {
    const seed = i < 3,
      ix = seed ? [0, 2, 4][i] : (i - 3) % 10,
      t = seed ? [0, 1, 2][i] : Math.floor((i - 3) / 10);
    const id = 'f' + String(i + 1).padStart(3, '0'),
      { city, stats } = shifts[ix],
      fleet = city.volunteers.length,
      tier = names[t];
    const kg = seed
      ? [277, 716, 1132][i]
      : t === 2
        ? showcase[ix][0]
        : Math.ceil((stats.kg * [104, 110][t]) / 100);
    const spec = {
      instance: city.id,
      tier,
      return_home: true,
      min_rescued_kg: kg,
      min_orders: Math.floor(kg / 17),
      max_drive_min: t === 2 ? showcase[ix][1] : Math.ceil((stats.drive * [108, 95][t]) / 100),
      min_volunteers: Math.ceil((fleet * [35, 60, 80][t]) / 100),
      min_pooled: Math.ceil(fleet * [0.5, 1, 1.5][t]),
      min_slack: [0, 3, 7][t],
      min_distance_pct: [12, 18, 24][t],
    };
    const needs = [
      `Deliver at least ${kg} kg and complete at least ${spec.min_orders} orders.`,
      `Bring at least ${spec.min_volunteers} volunteers home within ${spec.max_drive_min} total driving minutes.`,
      `Make at least ${spec.min_pooled} pickups while carrying another donation. Leave at least ${spec.min_slack} min of slack on every delivery.`,
      `Against each same-shift peer, change at least ${spec.min_distance_pct}% of order links and ${spec.min_distance_pct}% of driven legs. Use the higher slot floor.`,
      'If the share of differing orders is below that floor, change how the shared orders are routed.',
      "Also reroute shared orders when one schedule serves a strict subset of a creator seed's orders.",
    ];
    const summary =
      city.description +
      ' ' +
      [
        `Build a first shared run for the dispatch book by moving ${kg} kg before the counters close.`,
        `Pair nearby counters so a ${kg} kg recovery fits inside ${spec.max_drive_min} minutes on the road.`,
        `Show how ${spec.min_volunteers} or more volunteers can recover ${kg} kg with seven minutes of cold-chain headroom on every load.`,
      ][t];
    return {
      item_id: id,
      title: city.title + ' / ' + ['First circuit', 'Shared loads', 'Closing run'][t],
      brief: summary + ' ' + needs.join(' '),
      acceptance: 'One new schedule up to 65,536 bytes. Follow docs/FORMAT.md. ' + needs.join(' '),
      slot_path: 'schedules/' + id + '.json',
      check_kind: 'auto',
      points: [1, 3, 6][t],
      depends_on: [],
      spec,
      detail: {
        tier,
        summary,
        preview: 'thumbs/' + (seed ? '' : 'slot-') + id + '.svg',
        effort: {
          minutes: [10, 22, 45][t] + Math.floor(ix / [3, 2, 1][t]),
          model: ['light', 'standard', 'heavy'][t],
          why: [
            'Batch nearby orders and replay the closed tours.',
            'Compare pickup pairings and adjust the shortest return path.',
            'Search several batch orders per district and combine their weight and driving tradeoffs.',
          ][t],
        },
        needs,
      },
    };
  });
  return originals.concat(Array.from({length:200}, (_,i) => study(i).item));
}
if (import.meta.main) {
  for (let i=0;i<200;i++) {
    const { city } = study(i);
    writeFileSync('instances/'+city.id+'.json', JSON.stringify(city,null,2)+'\n');
  }
  for (const item of buildAllItems())
    writeFileSync('desk/items/' + item.item_id + '.json', JSON.stringify(item, null, 2) + '\n');
}
