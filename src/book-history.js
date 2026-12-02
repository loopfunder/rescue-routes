import { historyFrames } from './exhibition-state.js';

export function bookHistory({ currentBook, pause, leavePresence, timeline, getRows }) {
  const $ = (id) => document.getElementById(id);
  const panel = $('book-history'),
    slider = $('history-slider'),
    link = $('history-link');
  let frames = [],
    timer,
    revision = 0;
  const active = () => !panel.hidden;
  const requested = () => new URL(location.href).searchParams.get('replay') === '1';
  function stop() {
    clearInterval(timer);
    timer = undefined;
    $('history-play').textContent = 'Play history';
  }
  function show(position) {
    const frame = frames[position];
    if (!frame) return;
    slider.value = position;
    const visible = new Set(frame.ids);
    for (const row of frame.archives) visible.delete(row.id);
    for (const card of $('cards').children) card.hidden = !visible.has(card.hash.slice(1));
    const archived = frame.archives.map((row) => {
      const card = document.createElement('p');
      card.textContent = row.title + ' · ' + row.handle + ' · Historical schedule';
      return card;
    });
    $('archive-cards').replaceChildren(...archived);
    const date = frame.at
      ? new Date(frame.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
      : '';
    const action =
      frame.kind === 'start'
        ? 'Before the book opened'
        : frame.kind === 'published'
          ? 'Published schedules without a desk date'
          : (frame.kind === 'removed' ? 'Removed ' : 'Added ') +
            frame.id.toUpperCase() +
            ' · ' +
            frame.title +
            ' · ' +
            frame.handle;
    const count = frame.ids.length + (frame.ids.length === 1 ? ' schedule' : ' schedules');
    $('history-position').textContent = [date, action, count].filter(Boolean).join(' · ');
    slider.setAttribute('aria-valuetext', $('history-position').textContent);
    $('piece-count').textContent = count;
  }
  function play() {
    stop();
    if (frames.length < 2) return;
    if (+slider.value === frames.length - 1) show(0);
    $('history-play').textContent = 'Pause history';
    const interval = Math.min(250, 40000 / (frames.length - 1)) / Number($('history-speed').value);
    timer = setInterval(() => {
      show(+slider.value + 1);
      if (+slider.value >= frames.length - 1) stop();
    }, interval);
  }
  function rebuild() {
    if (!active()) return;
    const atEnd = frames.length > 1 && +slider.value === frames.length - 1;
    const position = +slider.value;
    frames = historyFrames(currentBook()?.schedules ?? [], getRows());
    slider.max = frames.length - 1;
    show(atEnd ? frames.length - 1 : Math.min(position, frames.length - 1));
  }
  async function enter() {
    const seq = ++revision;
    pause();
    leavePresence();
    stop();
    panel.hidden = false;
    document.body.classList.add('history-mode');
    document.dispatchEvent(new Event('dispatchhistorychange'));
    frames = [];
    slider.value = 0;
    rebuild();
    $('history-caption').textContent = 'Reading the dispatch history…';
    $('history-play').focus();
    panel.scrollIntoView({ block: 'start' });
    const history = await timeline;
    if (seq !== revision || !active()) return;
    $('history-caption').textContent = !history
      ? 'Desk history unavailable. Showing the published book.'
      : history.truncated
        ? 'Partial desk history with the published collection.'
        : 'Follow schedules as they enter and leave the collection.';
    rebuild();
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches && !document.hidden) play();
  }
  function exit(focus = true) {
    ++revision;
    stop();
    panel.hidden = true;
    document.body.classList.remove('history-mode');
    document.dispatchEvent(new Event('dispatchhistorychange'));
    $('archive-cards').replaceChildren();
    for (const card of $('cards').children) card.hidden = false;
    $('piece-count').textContent = $('cards').children.length + ' schedules';
    if (focus) link.focus();
  }
  function changeUrl(replay) {
    const url = new URL(location.href);
    if (replay) url.searchParams.set('replay', '1');
    else url.searchParams.delete('replay');
    window.history.pushState(null, '', url);
  }
  link.onclick = (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    changeUrl(true);
    enter();
  };
  $('history-exit').onclick = () => {
    changeUrl(false);
    exit();
  };
  $('history-play').onclick = () => (timer ? stop() : play());
  $('history-speed').onchange = () => {
    if (timer) play();
  };
  slider.oninput = () => {
    stop();
    show(+slider.value);
  };
  document.querySelector('nav a[href="#slots"]').addEventListener('click', () => {
    if (active()) {
      changeUrl(false);
      exit(false);
    }
  });
  $('cards').addEventListener('click', (e) => {
    if (active() && e.target.closest('a')) {
      changeUrl(false);
      exit(false);
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
  });
  addEventListener('popstate', () => {
    if (requested() && !active()) enter();
    if (!requested() && active()) exit();
  });
  if (requested()) enter();
  return rebuild;
}
