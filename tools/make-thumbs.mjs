import { mkdirSync, readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { itineraries, inks } from '../src/replay.js';
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
export function thumbnail(city, item, piece) {
  const w = 272,
    h = 144,
    pad = 11;
  const X = Math.max(...city.locations.map((l) => l.x)),
    Y = Math.max(...city.locations.map((l) => l.y));
  const scale = Math.min((w - 2 * pad) / X, (h - 2 * pad) / Y);
  const xy = ({ x, y }) => [
    Math.round((w - X * scale) / 2 + x * scale),
    Math.round((h - Y * scale) / 2 + y * scale),
  ];
  const ids = new Map(city.locations.map((l, i) => [i, xy(l)]));
  let art = '';
  if (piece) {
    for (const r of itineraries(city, piece)) {
      const [hx, hy] = ids.get(r.v.home_loc);
      let path = 'M' + hx + ',' + hy;
      for (const event of r.events) {
        const [x, y] = ids.get(event.to);
        path += 'H' + x + 'V' + y;
      }
      art += '<path stroke="' + r.ink + '" stroke-width="2" fill="none" d="' + path + '"/>';
    }
  } else if (Number(item.item_id.slice(1)) >= 101) {
    // An unfilled study shows demand between collection and receiving sites.
    // Each straight line names a requested pair, independent of any itinerary.
    const pairs = new Map();
    for (const order of city.orders) {
      const key = order.pickup_loc + '-' + order.dropoff_loc;
      pairs.set(key, (pairs.get(key) ?? 0) + 1);
    }
    for (const [key, count] of pairs) {
      const [from, to] = key.split('-').map(Number);
      const [x1, y1] = ids.get(from);
      const [x2, y2] = ids.get(to);
      art += '<path data-pair="' + key + '" data-orders="' + count +
        '" fill="none" stroke="#62837d" stroke-width="' + Math.min(3, 0.6 + count * 0.4) +
        '" d="M' + x1 + ',' + y1 + 'L' + x2 + ',' + y2 + '"/>';
    }
  } else {
    const tier = ['starter', 'standard', 'showcase'].indexOf(item.detail.tier);
    for (const v of city.volunteers) {
      const nodes = [
        v.home_loc,
        v.home_loc + 1,
        ...(tier ? [v.home_loc + 3] : []),
        v.home_loc + 4,
        ...(tier === 2 ? [v.home_loc + 6] : []),
        v.home_loc,
      ];
      const [x, y] = ids.get(nodes[0]);
      art +=
        '<path fill="none" stroke="' +
        inks[tier] +
        '" stroke-width="1.4" stroke-dasharray="4 2" d="M' +
        x +
        ',' +
        y +
        nodes
          .slice(1)
          .map((n) => 'H' + ids.get(n)[0] + 'V' + ids.get(n)[1])
          .join('') +
        '"/>';
    }
  }
  const donors = [],
    pantries = [];
  for (const [i, l] of city.locations.entries()) {
    const [x, y] = ids.get(i);
    if (l.kind === 'donor') donors.push('M' + (x - 1.4).toFixed(1) + ' ' + y + 'h2.8');
    if (l.kind === 'pantry') pantries.push('M' + x + ' ' + (y - 1.4).toFixed(1) + 'v2.8');
  }
  const legend = piece
    ? ''
    : '<rect x="5" y="120" width="166" height="20" rx="2" fill="#fcf8e7" stroke="#aab49d"/><text x="11" y="134" font-family="monospace" font-size="12" fill="#224b3e">' +
      item.detail.tier.toUpperCase() +
      ' / ' +
      item.spec.min_rescued_kg +
      ' KG</text>';
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 272 144"><title>' +
    city.title +
    ' · ' +
    item.detail.tier +
    '</title><defs><pattern id="city" width="13" height="13" patternUnits="userSpaceOnUse"><rect width="13" height="13" fill="#f6f1df"/><rect x="2" y="2" width="9" height="9" rx="1" fill="#dfddc9"/></pattern></defs><rect width="272" height="144" fill="url(#city)"/>' +
    art +
    '<path d="' +
    donors.join('') +
    '" stroke="#bf6927" stroke-width="3"/><path d="' +
    pantries.join('') +
    '" stroke="#287062" stroke-width="3"/>' +
    legend +
    '</svg>';
  if (Buffer.byteLength(svg) >= 20000) throw Error('thumbnail exceeds 20 KB: ' + item.item_id);
  return svg;
}
export function makeThumbs(index) {
  mkdirSync('thumbs', { recursive: true });
  for (const item of index.items) {
    const file = 'schedules/' + item.item_id + '.json',
      piece = existsSync(file) ? read(file) : null;
    const svg = thumbnail(read('instances/' + item.spec.instance + '.json'), item, piece);
    writeFileSync('thumbs/' + (piece ? '' : 'slot-') + item.item_id + '.svg', svg + '\n');
  }
}
if (import.meta.main)
  makeThumbs({
    items: readdirSync('desk/items')
      .sort()
      .map((f) => read('desk/items/' + f)),
  });
