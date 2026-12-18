'use strict';
/* The panel: the sidebar, and the first tab of the queue window. */

const $ = (id) => document.getElementById(id);
const COLORS = { blue: '#37adff', turquoise: '#00c79a', green: '#51cd00', yellow: '#ffcb00', orange: '#ff9f00', red: '#ff613d', pink: '#ff4bda', purple: '#af51f5' };
let view = null;
let armedDrop = null;

const send = (msg) => browser.runtime.sendMessage(msg);
const sizeOf = () => Number(document.querySelector('input[name=size]:checked')?.value ?? 4);

function startLabel() {
  const n = Math.max(1, Math.min(200, Math.round(Number($('total').value) || 1)));
  $('start').textContent = `Start · ${n} ${n === 1 ? 'queue' : 'queues'}`;
  const hint = $('size-hint');
  hint.textContent = sizeOf() === 4 ? '4 is best' : '4 is best: more at once means more captchas on screen';
  hint.classList.toggle('off', sizeOf() !== 4);
}
$('total').addEventListener('input', startLabel);
for (const r of document.querySelectorAll('input[name=size]')) r.addEventListener('change', startLabel);
$('auto').addEventListener('change', () => send({ cmd: 'settings', auto: $('auto').checked }));

$('start').addEventListener('click', async () => {
  $('error').hidden = true;
  $('start').disabled = true;
  const res = await send({ cmd: 'start', url: $('url').value, total: $('total').value, size: sizeOf(), auto: $('auto').checked });
  $('start').disabled = false;
  if (res?.error) { $('error').textContent = res.error; $('error').hidden = false; }
});
$('url').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('start').click(); });
$('done').addEventListener('click', () => send({ cmd: 'done' }));
$('stop').addEventListener('click', () => send({ cmd: 'stop' }));
$('drop-all').addEventListener('click', () => {
  const b = $('drop-all');
  if (armedDrop) { clearTimeout(armedDrop); armedDrop = null; b.textContent = 'Drop all'; send({ cmd: 'dropAll' }); return; }
  b.textContent = 'Sure? Drop all';
  armedDrop = setTimeout(() => { armedDrop = null; b.textContent = 'Drop all'; }, 3000);
});

// ---- Showing the state -------------------------------------------------------------------------------------------

function minutes(text) {
  if (!text) return Infinity;
  if (/less than a minute/i.test(text)) return 0;
  if (/more than an hour/i.test(text)) return 90;
  const h = /(\d+)\s*hours?/i.exec(text);
  const m = /(\d+)\s*min/i.exec(text);
  return !h && !m ? Infinity : Number(h?.[1] ?? 0) * 60 + Number(m?.[1] ?? 0);
}
function since(t) {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
}
function clock(seconds) {
  if (seconds == null) return '';
  const m = Math.floor(seconds / 60), s = seconds % 60;
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}:${String(s).padStart(2, '0')}`;
}
function statusText(q) {
  if (q.turn) return 'Let in! Click to open';
  if (q.status === 'closed') return 'Tab closed. Click to open it again';
  switch (q.kind) {
    case 'wait': return `In queue: ${q.text}`;
    case 'early': return q.seconds != null ? `Early: starts in ${clock(q.seconds)}` : `Early: starts ${q.starts ?? 'soon'}`;
    case 'check': return 'Solve the captcha';
    case 'ended': return 'Queue ended: sold out';
    default: return 'Loading…';
  }
}
/** Let in first, then furthest through, then fewest minutes; then early ones, then the rest by number. */
function rank(q) {
  if (q.turn) return [0, 0, q.n];
  if (q.kind === 'wait') return [1, -(q.progress ?? -1), minutes(q.text), q.n];
  if (q.kind === 'early') return [2, q.seconds ?? Infinity, q.n];
  return [3, q.n];
}
function compare(a, b) {
  const x = rank(a), y = rank(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

function button(label, title, onClick) {
  const b = document.createElement('button');
  b.textContent = label;
  b.title = title;
  b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
  return b;
}

function tile(q) {
  const li = document.createElement('li');
  li.className = 'q';
  li.dataset.id = q.id;
  li.dataset.status = q.status;
  if (q.kind) li.dataset.kind = q.kind;
  if (q.near && !q.turn && q.kind !== 'ended') li.dataset.near = '';
  if (q.turn) li.dataset.turn = '';
  li.title = 'Open this queue';
  li.addEventListener('click', () => send({ cmd: 'show', id: q.id }));

  const top = document.createElement('div');
  top.className = 'q-top';
  const dot = document.createElement('span');
  dot.className = 'dot';
  dot.style.background = COLORS[q.color] ?? '#999';
  const name = document.createElement('span');
  name.className = 'q-name';
  name.textContent = q.name;
  const tag = document.createElement('span');
  tag.className = 'q-tag';
  tag.textContent = q.status === 'held' ? `held ${since(q.heldAt)}` : q.status === 'open' ? 'open' : '';
  if (q.status === 'held') tag.dataset.heldAt = q.heldAt;
  const actions = document.createElement('span');
  actions.className = 'q-actions';
  actions.append(
    button('Copy', 'Copy this queue\'s link (with its queue ID)', async () => {
      const { link } = await send({ cmd: 'copy', id: q.id });
      if (link) await navigator.clipboard.writeText(link);
    }),
  );
  if (q.status === 'open' && (q.kind === 'wait' || q.kind === 'early' || q.kind === 'turn')) {
    actions.append(button('Hold', 'Hide this tab. It keeps its place in line', () => send({ cmd: 'hold', id: q.id })));
  }
  actions.append(button('✕', 'Drop this queue: closes it and deletes its container', () => send({ cmd: 'drop', id: q.id })));
  top.append(dot, name, tag, actions);

  const status = document.createElement('div');
  status.className = 'q-status';
  status.textContent = statusText(q);
  li.append(top, status);

  if (q.kind === 'wait' && q.progress != null && !q.turn && q.status !== 'closed') {
    const bar = document.createElement('span');
    bar.className = 'glizzy';
    bar.style.setProperty('--p', `${q.progress}%`);
    bar.title = `${q.progress}% through the queue`;
    const fill = document.createElement('span');
    fill.className = 'glizzy-fill';
    const dog = document.createElement('span');
    dog.className = 'glizzy-dog';
    dog.textContent = '\u{1F32D}';
    bar.append(fill, dog);
    li.append(bar);
  }
  return li;
}

function render() {
  if (!view) return;
  const qs = [...view.queues].sort(compare);
  const held = view.queues.filter((q) => q.status === 'held').length;
  $('count').textContent = view.queues.length ? `· ${held} held of ${view.queues.length}` : '';
  $('empty').hidden = view.queues.length > 0;
  $('drop-all').hidden = view.queues.length === 0;
  $('queues').replaceChildren(...qs.map(tile));

  $('ended').hidden = !view.ended || view.running;
  $('run').hidden = !view.running;
  $('setup').hidden = view.running;
  if (view.running) {
    const waiting = view.queues.filter((q) => q.batch && q.status === 'open').length;
    $('run-text').textContent = `Solve the captcha in the ${waiting === 1 ? 'open tab' : `${waiting} open tabs`}. `
      + `Each one is held by itself once it's in line${view.auto ? '' : ' (press Done when they are)'}. `
      + `Opened ${view.next} of ${view.total}.`;
  }
}

function adopt(next) {
  const first = !view;
  view = next;
  if (first) {
    if (next.url) $('url').value = next.url;
    if (next.total) $('total').value = next.total;
    const r = document.querySelector(`input[name=size][value="${next.size}"]`);
    if (r) r.checked = true;
    $('auto').checked = next.auto !== false;
    startLabel();
  }
  render();
}

const port = browser.runtime.connect({ name: 'panel' });
port.onMessage.addListener(adopt);
// The held-for timers tick in place, so the list is not rebuilt under the mouse.
setInterval(() => { for (const t of document.querySelectorAll('.q-tag[data-held-at]')) t.textContent = `held ${since(Number(t.dataset.heldAt))}`; }, 1000);
startLabel();
