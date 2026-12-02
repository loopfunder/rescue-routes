import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addedCredit, credit } from './history.mjs';
import { readBaseJson, loadProject } from '../desk-check/lib/common.mjs';
import { evaluate } from '../desk-check/schedule.mjs';
import { greedy } from '../greedy.mjs';
import { makeThumbs } from '../make-thumbs.mjs';
const root = fileURLToPath(new URL('../../', import.meta.url));
export const addedBy = (file, cwd = root) => addedCredit('schedules/' + file, cwd);
export const authorFrom = (record) =>
  credit(record, loadProject(join(root, 'desk/project.json')).desk_bot_id);
export function main() {
  const items = readdirSync('desk/items')
    .sort()
    .map((f) => readBaseJson('desk/items/' + f));
  const schedules = [];
  for (const item of items) {
    if (!existsSync(item.slot_path)) continue;
    const piece = JSON.parse(readFileSync(item.slot_path)),
      city = JSON.parse(readFileSync('instances/' + piece.instance + '.json'));
    const author =
      (process.argv.includes('--local') ? undefined : authorFrom(addedBy(piece.id + '.json'))) ??
      (Number(piece.id.slice(1)) <= 3 ? 'Loopfunder' : 'unknown');
    const { stats } = evaluate(piece, city),
      baseline = evaluate({ ...piece, routes: greedy(city) }, city).stats;
    schedules.push({
      ...piece,
      author,
      stats,
      baseline,
      totalKg: city.orders.reduce((s, o) => s + o.weight_kg, 0),
    });
  }
  const index = { version: 1, schedules, items };
  const serialized = JSON.stringify(index) + '\n';
  if (process.argv.includes('--check')) {
    if (readFileSync('schedules/index.json', 'utf8') !== serialized)
      throw Error('schedules/index.json is out of date');
    return;
  }
  makeThumbs(index);
  writeFileSync('schedules/index.json', serialized);
  console.log(
    'Indexed ' +
      schedules.length +
      ' schedules and ' +
      items.filter(i => Number(i.item_id.slice(1)) > 4 && !schedules.some(s => s.id === i.item_id)).length +
      ' unfilled source studies.',
  );
}
