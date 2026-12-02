import { vehiclePosition } from './replay.js';
const TAU = Math.PI * 2;
function line(ctx, points, color, width) {
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}
function noise(x, y) {
  const v = Math.sin(x * 37.9 + y * 79.7) * 43758.55;
  return v - Math.floor(v);
}
export function makeMap(canvas, city, routes, selected) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  const paper = document.createElement('canvas');
  paper.width = canvas.width;
  paper.height = canvas.height;
  const bg = paper.getContext('2d');
  bg.scale(dpr, dpr);
  bg.fillStyle = '#ece9d8';
  bg.fillRect(0, 0, w, h);
  const angle = -0.14,
    cos = Math.cos(angle),
    sin = Math.sin(angle);
  const rotate = ({ x, y }) => [x * cos - y * sin, x * sin + y * cos];
  const focus = routes.find((r) => r.v.id === selected);
  const visible = focus
    ? [focus.v.home_loc, ...focus.events.map((e) => e.to)].map((i) => city.locations[i])
    : city.locations;
  const coords = visible.map(rotate);
  const xs = coords.map((p) => p[0]),
    ys = coords.map((p) => p[1]);
  const xmin = Math.min(...xs),
    ymin = Math.min(...ys),
    xmax = Math.max(...xs),
    ymax = Math.max(...ys);
  const scale = Math.min(
    (w - 72) / Math.max(1, xmax - xmin),
    (h - 78) / Math.max(1, ymax - ymin),
    focus ? 23 : 18,
  );
  const ox = (w - (xmax - xmin) * scale) / 2 - xmin * scale,
    oy = (h - 12 - (ymax - ymin) * scale) / 2 - ymin * scale;
  const place = (loc) => {
    const [x, y] = rotate(loc);
    return [ox + x * scale, oy + y * scale];
  };
  bg.save();
  bg.translate(ox, oy);
  bg.rotate(angle);
  bg.scale(scale, scale);
  // City blocks and courtyards sit between the integer street intersections.
  const reach = Math.ceil(Math.max(w, h) / scale) + 12;
  const extent = Math.min(450, reach + Math.max(xmax, ymax));
  const block = scale < 9 ? 3 : 2;
  for (let x = -reach; x < extent; x += block) {
    for (let y = -reach; y < extent; y += block) {
      const n = noise(x, y),
        district = noise(Math.floor(x / 9), Math.floor(y / 10));
      const green = district > 0.85;
      bg.fillStyle = green ? '#cbd9ba' : n < 0.24 ? '#e6ddc8' : '#dfddcf';
      bg.fillRect(x + 0.16, y + 0.16, block - 0.34, block - 0.34);
      if (green) {
        bg.fillStyle = '#b9ccac';
        for (let j = 0; j < 3; j++) {
          bg.beginPath();
          bg.arc(
            x + 0.45 + noise(j, x + y) * (block - 0.9),
            y + 0.45 + noise(y - j, x) * (block - 0.9),
            0.2,
            0,
            TAU,
          );
          bg.fill();
        }
      } else {
        bg.fillStyle = n > 0.5 ? '#d1d0c1' : '#d6cdbf';
        bg.fillRect(x + 0.36, y + 0.36, block - 0.74, block * 0.25);
        if (n > 0.3) bg.fillRect(x + 0.42, y + block * 0.56, block * 0.39, block * 0.27);
      }
    }
  }
  for (let i = -reach; i < extent; i += 8) {
    line(
      bg,
      [
        [i, -reach],
        [i, extent],
      ],
      '#cfccb8',
      0.63,
    );
    line(
      bg,
      [
        [i, -reach],
        [i, extent],
      ],
      '#f9f4df',
      0.45,
    );
    line(
      bg,
      [
        [-reach, i],
        [extent, i],
      ],
      '#cfccb8',
      0.57,
    );
    line(
      bg,
      [
        [-reach, i],
        [extent, i],
      ],
      '#f9f4df',
      0.41,
    );
  }
  bg.restore();
  // A river in the map margin, beyond the modeled street network.
  const left = Math.min(...city.locations.map((l) => place(l)[0]));
  const bank = Math.max(0, left - 10);
  bg.beginPath();
  bg.moveTo(-2, -2);
  bg.lineTo(bank * 0.8, -2);
  bg.bezierCurveTo(bank * 0.2, h * 0.3, bank * 0.86, h * 0.56, bank * 0.37, h + 2);
  bg.lineTo(-2, h + 2);
  bg.closePath();
  bg.fillStyle = '#b4d0c7';
  bg.fill();
  bg.strokeStyle = '#97b9ae';
  bg.lineWidth = 1.5;
  bg.stroke();
  if (bank > 28) {
    bg.save();
    bg.translate(bank * 0.29, h * 0.67);
    bg.rotate(-Math.PI / 2 + 0.035);
    bg.fillStyle = '#5a8177';
    bg.font = 'italic 12px Georgia';
    bg.fillText('Canal Reach', 0, 0);
    bg.restore();
    for (let j = 0; j < 11; j++) {
      const x = 4 + noise(j, 12) * bank * 0.28,
        y = noise(13, j) * h;
      line(
        bg,
        [
          [x, y],
          [x + 6, y - 1],
          [x + 11, y],
        ],
        '#a1bfb5',
        1,
      );
    }
  }
  for (const r of routes) {
    if (selected && r.v.id !== selected) bg.globalAlpha = 0.14;
    const pts = [place(city.locations[r.v.home_loc])];
    for (const e of r.events) {
      const from = city.locations[e.from],
        to = city.locations[e.to];
      pts.push(place({ x: to.x, y: from.y }), place(to));
    }
    bg.lineCap = 'round';
    bg.lineJoin = 'round';
    line(bg, pts, '#fff9e1', w < 440 ? 3.5 : 5);
    line(bg, pts, r.ink, w < 440 ? 1.6 : 2.6);
    bg.globalAlpha = 1;
  }
  const served = new Set(
    routes
      .filter((r) => !selected || r.v.id === selected)
      .flatMap((r) => r.events.filter((e) => e.order).map((e) => e.to)),
  );
  for (const [i, l] of city.locations.entries()) {
    if (l.kind === 'home') continue;
    const [x, y] = place(l),
      radius = w < 440 ? 2.6 : 3.6;
    bg.globalAlpha = served.has(i) ? 1 : 0.43;
    bg.beginPath();
    if (l.kind === 'pantry') {
      bg.moveTo(x, y - radius - 1);
      bg.lineTo(x + radius + 1, y);
      bg.lineTo(x, y + radius + 1);
      bg.lineTo(x - radius - 1, y);
      bg.closePath();
    } else bg.arc(x, y, radius, 0, TAU);
    bg.fillStyle = l.kind === 'pantry' ? '#237767' : '#d78a31';
    bg.fill();
    bg.strokeStyle = '#fff9df';
    bg.lineWidth = 1;
    bg.stroke();
  }
  bg.globalAlpha = 1;
  const labels = focus
    ? [focus.v]
    : city.volunteers.filter(
        (_, i) => i % Math.ceil(city.volunteers.length / (w < 450 ? 2 : 4)) === 0,
      );
  for (const [i, v] of labels.entries()) {
    const home = city.locations[v.home_loc],
      [x, y] = place(home);
    bg.save();
    bg.translate(x + 4, y - 12);
    bg.rotate(angle);
    bg.font = 'bold ' + (w < 450 ? 8 : 10) + 'px monospace';
    bg.fillStyle = '#475648';
    bg.strokeStyle = '#f5f1df';
    bg.lineWidth = 3;
    const label =
      home.name.split(' ')[0].toUpperCase() + ' ' + ['WARD', 'MARKET', 'END', 'SQUARE'][i % 4];
    bg.strokeText(label, 0, 0);
    bg.fillText(label, 0, 0);
    bg.restore();
  }
  if (focus) {
    const seen = new Set();
    for (const e of focus.events) {
      if (seen.has(e.to) || e.action === 'return') continue;
      seen.add(e.to);
      const l = city.locations[e.to],
        [x, y] = place(l);
      bg.font = '10px monospace';
      bg.fillStyle = '#163e35';
      bg.strokeStyle = '#fcf9e9';
      bg.lineWidth = 3;
      const label = l.name.split(' ').slice(0, 2).join(' ');
      bg.strokeText(label, x + 6, y - 6);
      bg.fillText(label, x + 6, y - 6);
    }
  }
  const draw = (minute) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(paper, 0, 0);
    ctx.scale(dpr, dpr);
    for (const r of routes) {
      if (selected && r.v.id !== selected) continue;
      const [x, y] = place(vehiclePosition(city, r, minute));
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.fillStyle = '#fffced';
      ctx.fillRect(-6, -4, 13, 9);
      ctx.fillStyle = '#173e35';
      ctx.fillRect(-5, -3, 8, 6);
      ctx.fillRect(3, -1, 3, 4);
      ctx.beginPath();
      ctx.arc(-3, 3.5, 1.5, 0, TAU);
      ctx.arc(4, 3.5, 1.5, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  };
  draw.toScreen = place;
  draw.toWorld = (px, py) => {
    const x = (px - ox) / scale, y = (py - oy) / scale;
    return {x:x * cos + y * sin, y:y * cos - x * sin};
  };
  return draw;
}
