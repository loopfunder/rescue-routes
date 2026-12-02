import { slotId } from './exhibition-state.js';

// The map projection is shared with the route renderer, so zoom and screen width
// don't change which city intersection a visitor is pointing at.
export function connectVisitors({ currentShift, mapPoint, screenPoint }) {
  const toggle = document.querySelector('#presence-switch');
  const count = document.querySelector('#presence-count');
  const layer = document.querySelector('#visitor-markers');
  const canvas = document.querySelector('#map');
  let session,
    state,
    generation = 0,
    lastMove = -Infinity;
  const center = () => ({
    ...mapPoint(canvas.clientWidth / 2, canvas.clientHeight / 2),
    slot: currentShift(),
  });
  function paint() {
    layer.replaceChildren();
    for (const badge of document.querySelectorAll('.visiting')) badge.remove();
    if (!state?.enabled) return;
    const people = Number.isSafeInteger(state.count) && state.count >= 0 ? state.count : 0;
    const others = [];
    const spots = new Map();
    for (const v of (Array.isArray(state.visitors) ? state.visitors : []).slice(0, 50)) {
      if (
        !v ||
        v.key === state.selfKey ||
        !slotId.test(v.slot) ||
        !Number.isFinite(v.x) ||
        !Number.isFinite(v.y)
      )
        continue;
      spots.set(v.slot, (spots.get(v.slot) || 0) + 1);
      if (v.slot !== currentShift()) continue;
      const [x, y] =
        screenPoint({
          x: Math.max(-10000, Math.min(10000, v.x)),
          y: Math.max(-10000, Math.min(10000, v.y)),
        }) || [];
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const marker = document.createElement('i');
      marker.className = 'visitor-marker';
      marker.style.left = x + 'px';
      marker.style.top = y + 'px';
      const label = /^[a-z0-9][a-z0-9-]{0,38}$/i.test(v.handle || '')
        ? '@' + v.handle
        : 'A visitor';
      marker.title = label;
      others.push(label);
      layer.append(marker);
    }
    for (const [id, n] of spots) {
      const card =
        document.getElementById('shift-' + id) ||
        document.querySelector('#cards a[href="#' + id + '"]');
      if (!card) continue;
      const badge = document.createElement('span');
      badge.className = 'visiting';
      badge.textContent = n === 1 ? '1 visitor' : n + ' visitors';
      card.append(badge);
    }
    count.textContent =
      people +
      (people === 1 ? ' person here' : ' people here') +
      (others.length ? ' · On this map: ' + others.join(', ') : '');
  }
  function stop() {
    ++generation;
    session?.leave();
    session = state = undefined;
    toggle.checked = false;
    count.textContent = '';
    paint();
  }
  toggle.onchange = async () => {
    if (!toggle.checked) {
      stop();
      return;
    }
    const seq = ++generation;
    try {
      const response = await fetch(
        'https://loopfunder.com/api/desk?action=presence&project=rescue-routes',
        { credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(8000) },
      );
      if (!response.ok || !(await response.json()).enabled) throw Error();
      const provider = await import('https://loopfunder.com/js/world-presence.js');
      if (seq !== generation) return;
      session = provider.createPresence?.() ?? provider;
      const result = await session.join('rescue-routes', {
        initialPoint: center(),
        onChange(next) {
          if (seq !== generation) return;
          if (!next?.enabled) {
            stop();
            return;
          }
          state = next;
          paint();
        },
      });
      if (seq === generation && !result?.active) stop();
    } catch {
      if (seq === generation) {
        stop();
        count.textContent = 'Visitor sharing unavailable';
      }
    }
  };
  canvas.addEventListener('pointermove', (e) => {
    if (!session || performance.now() - lastMove < 200) return;
    lastMove = performance.now();
    const rect = canvas.getBoundingClientRect();
    session.move({
      ...mapPoint(e.clientX - rect.left, e.clientY - rect.top),
      slot: currentShift(),
    });
  });
  document.addEventListener('dispatchrowschange', () => {
    if (session) paint();
  });
  canvas.addEventListener('projectionchange', () => {
    if (session) {
      session.move(center());
      paint();
    }
  });
  document.addEventListener('focusin', (e) => {
    if (!session) return;
    const slot =
      e.target.closest('.slot-row')?.id.replace('shift-', '') ||
      e.target.closest('.card')?.hash.slice(1);
    session.move(slot ? { x: 0, y: 0, slot } : center());
  });
  addEventListener('pagehide', stop);
  return stop;
}
