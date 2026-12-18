'use strict';
/* global READ_PAGE, readQueue, minutes, isWaitingRoom */
/*
 * PokePings Queue. Every queue is a tab in its own Firefox container, so it has its own cookies and joins the
 * waiting room as a new visitor. Tabs open a few at a time in a queue window; once a tab is in line it is hidden
 * (still running) and the next one opens. The panel lists every queue with its wait, its progress and its hot dog.
 */

const COLORS = ['blue', 'turquoise', 'green', 'yellow', 'orange', 'red', 'pink', 'purple'];
const READ_EVERY_MS = 4000;
const NEAR_PROGRESS = 90;
const NEAR_MINUTES = 5;
const PANEL = browser.runtime.getURL('panel.html');

let state = {
  url: '', total: 20, size: 4, auto: true, // the last run's settings
  next: 0, running: false, // how many of this run's queues have been opened
  windowId: null, homeTabId: null, seq: 0, queues: [],
};

// ---- Saving and telling the panels -------------------------------------------------------------------------------

const ports = new Set();
let saveTimer = null;
function changed() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => browser.storage.local.set({ state }), 400);
  const view = snapshot();
  for (const port of ports) port.postMessage(view);
}
function snapshot() {
  return {
    url: state.url, total: state.total, size: state.size, auto: state.auto, running: state.running, next: state.next, ended: Boolean(state.ended),
    queues: state.queues.map((q) => ({ ...q })),
  };
}

browser.runtime.onConnect.addListener((port) => {
  if (port.name !== 'panel') return;
  ports.add(port);
  port.onDisconnect.addListener(() => ports.delete(port));
  port.postMessage(snapshot());
});

// ---- Helpers -----------------------------------------------------------------------------------------------------

const byId = (id) => state.queues.find((q) => q.id === id);
const byTab = (tabId) => state.queues.find((q) => q.tabId === tabId);
const batchOpen = () => state.queues.filter((q) => q.batch && q.status === 'open');

async function tabExists(tabId) {
  if (tabId == null) return null;
  try { return await browser.tabs.get(tabId); } catch { return null; }
}

/** The window the queues live in, made if it is gone. Its first tab is this panel, so hiding a tab always works. */
async function queueWindow() {
  if (state.windowId != null) {
    try { await browser.windows.get(state.windowId); } catch { state.windowId = null; }
  }
  if (state.windowId == null) {
    const win = await browser.windows.create({ url: PANEL });
    state.windowId = win.id;
    state.homeTabId = win.tabs[0].id;
    await browser.tabs.update(state.homeTabId, { pinned: true }).catch(() => {});
  } else if (!(await tabExists(state.homeTabId))) {
    const home = await browser.tabs.create({ windowId: state.windowId, url: PANEL, pinned: true, active: false });
    state.homeTabId = home.id;
  }
  return state.windowId;
}

// ---- Opening, holding, showing -----------------------------------------------------------------------------------

async function openQueue(fromRun) {
  const n = ++state.seq;
  const color = COLORS[(n - 1) % COLORS.length];
  const identity = await browser.contextualIdentities.create({ name: `Queue ${n}`, color, icon: 'fingerprint' });
  const windowId = await queueWindow();
  const q = {
    id: `q${n}`, n, name: `Queue ${n}`, color, cookieStoreId: identity.cookieStoreId, tabId: null,
    status: 'open', batch: fromRun, kind: null, text: '', progress: null, seconds: null,
    link: state.url, openedAt: Date.now(), heldAt: null, readAt: 0, near: false, turn: false,
  };
  state.queues.push(q);
  const tab = await browser.tabs.create({ windowId, url: state.url, cookieStoreId: identity.cookieStoreId, active: true });
  q.tabId = tab.id;
  await browser.windows.update(windowId, { focused: true }).catch(() => {});
  changed();
  return q;
}

/** Opens the next queues of the run until `size` are waiting for the person. */
let filling = false;
async function fill() {
  if (filling) return;
  filling = true;
  try {
    while (state.running && state.next < state.total && batchOpen().length < state.size) {
      state.next += 1;
      await openQueue(true);
    }
    if (state.running && state.next >= state.total && batchOpen().length === 0) {
      state.running = false;
      notify('done', 'All queues are in line', `${state.queues.filter((q) => q.status === 'held').length} queues are held. They keep running, hidden in the queue window.`);
    }
  } finally {
    filling = false;
    changed();
  }
}

/** Hides a queue's tab. It keeps running and keeps its place in line. */
async function hold(q) {
  const tab = await tabExists(q.tabId);
  if (!tab) return;
  if (tab.active) {
    // Firefox cannot hide the tab you are looking at: move to the next queue waiting for its captcha, or the panel.
    const waiting = batchOpen().find((o) => o !== q && o.tabId != null && o.kind !== 'wait' && o.kind !== 'early');
    let to = waiting?.tabId;
    if (to == null || !(await tabExists(to))) { await queueWindow(); to = state.homeTabId; }
    if (tab.windowId !== state.windowId) {
      const others = await browser.tabs.query({ windowId: tab.windowId, hidden: false });
      const other = others.find((t) => t.id !== tab.id);
      if (other) to = other.id;
    }
    await browser.tabs.update(to, { active: true }).catch(() => {});
  }
  const hidden = await browser.tabs.hide(q.tabId).catch(() => []);
  if (!hidden.length) return;
  q.status = 'held';
  q.batch = false;
  q.heldAt = q.heldAt ?? Date.now();
  changed();
  fill();
}

/** Brings a queue to the front, opening it again in its own container if its tab was closed. */
async function show(q) {
  let tab = await tabExists(q.tabId);
  if (!tab) {
    const windowId = await queueWindow();
    tab = await browser.tabs.create({ windowId, url: q.link || state.url, cookieStoreId: q.cookieStoreId, active: true });
    q.tabId = tab.id;
  } else {
    await browser.tabs.show(q.tabId).catch(() => {});
    await browser.tabs.update(q.tabId, { active: true });
  }
  await browser.windows.update(tab.windowId, { focused: true }).catch(() => {});
  q.status = 'open';
  q.batch = false;
  changed();
}

async function drop(q) {
  state.queues = state.queues.filter((o) => o !== q);
  if (q.tabId != null) await browser.tabs.remove(q.tabId).catch(() => {});
  await browser.contextualIdentities.remove(q.cookieStoreId).catch(() => {});
  changed();
  fill();
}

// ---- Reading the queues ------------------------------------------------------------------------------------------

async function read(q) {
  q.readAt = Date.now();
  let result;
  try {
    [result] = await browser.tabs.executeScript(q.tabId, { code: READ_PAGE });
  } catch { return; } // loading, or a page Firefox will not let extensions read
  if (!result) return;
  let found = readQueue(result);
  if (isWaitingRoom(result.url)) q.link = result.url; // the queue's own link, with its queue ID
  else if (!found && (q.kind === 'wait' || q.kind === 'turn')) found = { kind: 'turn' }; // sent on to the store
  if (!found) {
    if (q.kind && result.text.trim()) { q.kind = null; changed(); }
    return;
  }
  const before = JSON.stringify([q.kind, q.text, q.progress, q.seconds]);
  q.kind = found.kind;
  q.text = found.text ?? '';
  if (found.kind === 'wait') q.progress = found.progress ?? q.progress;
  q.seconds = found.seconds ?? null;
  q.starts = found.starts ?? null;

  if (found.kind === 'wait' && !q.near && ((q.progress ?? 0) >= NEAR_PROGRESS || minutes(q.text) <= NEAR_MINUTES)) {
    q.near = true;
    chime('near');
  }
  if (found.kind === 'turn' && !q.turn) {
    q.turn = true;
    chime('turn');
    notify(`turn-${q.id}`, `${q.name} got let in!`, 'Click to open it. Your time to check out has started.');
    if (q.status === 'held') { await browser.tabs.show(q.tabId).catch(() => {}); q.status = 'open'; }
  }
  if (found.kind === 'ended') queueEnded();
  if (state.auto && q.batch && q.status === 'open' && (found.kind === 'wait' || found.kind === 'early')) await hold(q);
  if (JSON.stringify([q.kind, q.text, q.progress, q.seconds]) !== before) changed();
}

let reading = false;
setInterval(async () => {
  if (reading) return;
  reading = true;
  try {
    const now = Date.now();
    const due = state.queues.filter((q) => q.tabId != null && q.status !== 'closed' && now - q.readAt >= READ_EVERY_MS).slice(0, 12);
    await Promise.all(due.map(read));
  } finally { reading = false; }
}, 1000);

/** The waiting room says the event is over (sold out): the run opens nothing more, and the person is told once. */
let endedAt = 0;
function queueEnded() {
  if (state.running) {
    state.running = false;
    state.ended = true;
    changed();
  }
  if (Date.now() - endedAt < 10 * 60e3) return;
  endedAt = Date.now();
  notify('ended', 'The queue has ended', 'The waiting room says the event is over (sold out). No more queues will open.');
}

// ---- Sounds and notifications ------------------------------------------------------------------------------------

let audio = null;
function chime(kind) {
  try {
    audio = audio ?? new AudioContext();
    const notes = kind === 'turn' ? [660, 880, 1175] : [520, 700];
    notes.forEach((f, i) => {
      const t = audio.currentTime + i * 0.16;
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.frequency.value = f;
      osc.type = 'sine';
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(kind === 'turn' ? 0.35 : 0.18, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      osc.connect(gain).connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.55);
    });
  } catch { /* no sound device */ }
}

function notify(id, title, message) {
  browser.notifications.create(id, { type: 'basic', title, message, iconUrl: browser.runtime.getURL('icons/96.png') }).catch(() => {});
}
browser.notifications.onClicked.addListener((id) => {
  const q = id.startsWith('turn-') ? byId(id.slice(5)) : null;
  if (q) show(q);
});

// ---- Tabs closing ------------------------------------------------------------------------------------------------

browser.tabs.onRemoved.addListener((tabId) => {
  if (tabId === state.homeTabId) state.homeTabId = null;
  const q = byTab(tabId);
  if (!q) return;
  q.tabId = null;
  if (q.kind === 'wait' || q.kind === 'early' || q.kind === 'turn' || q.status === 'held') {
    // Its container still has the waiting room's cookie, so its place in line is not lost: Open brings it back.
    q.status = 'closed';
    q.batch = false;
    changed();
  } else {
    drop(q); // an unsolved captcha: nothing to keep
  }
});
browser.windows.onRemoved.addListener((windowId) => {
  if (windowId === state.windowId) { state.windowId = null; state.homeTabId = null; changed(); }
});

browser.browserAction.onClicked.addListener(() => browser.sidebarAction.toggle());

// ---- Commands from the panel -------------------------------------------------------------------------------------

browser.runtime.onMessage.addListener((msg) => (msg?.cmd ? command(msg) : undefined));

async function command(msg) {
  const q = msg.id ? byId(msg.id) : null;
  switch (msg.cmd) {
    case 'state': return snapshot();
    case 'start': {
      let url;
      try { url = new URL(String(msg.url).trim()); } catch { return { error: 'Paste the store link first.' }; }
      if (!/^https?:$/.test(url.protocol)) return { error: 'That is not a web link.' };
      state.url = url.href;
      state.total = Math.max(1, Math.min(200, Math.round(Number(msg.total) || 1)));
      state.size = Math.max(1, Math.min(8, Math.round(Number(msg.size) || 4)));
      state.auto = msg.auto !== false;
      state.next = 0;
      state.ended = false;
      if (!state.queues.length) state.seq = 0; // numbering starts again at Queue 1
      state.running = true;
      changed();
      await fill();
      return {};
    }
    case 'settings':
      if (typeof msg.auto === 'boolean') state.auto = msg.auto;
      changed();
      return {};
    case 'done': // the person has solved the open ones: hold every one that is in line, keep the rest open
      for (const o of batchOpen()) if (o.kind === 'wait' || o.kind === 'early' || o.kind === 'turn') await hold(o);
      await fill();
      return {};
    case 'stop':
      state.running = false;
      changed();
      return {};
    case 'hold': if (q) await hold(q); return {};
    case 'show': if (q) await show(q); return {};
    case 'drop': if (q) await drop(q); return {};
    case 'dropAll':
      state.running = false;
      for (const o of [...state.queues]) await drop(o);
      return {};
    case 'copy': return { link: q?.link ?? '' };
    default: return { error: 'unknown' };
  }
}

// ---- Starting up: find the queues again after Firefox restarts ---------------------------------------------------

(async () => {
  const saved = (await browser.storage.local.get('state')).state;
  if (saved) state = { ...state, ...saved, running: false };
  const identities = new Set((await browser.contextualIdentities.query({})).map((c) => c.cookieStoreId));
  const tabs = await browser.tabs.query({});
  state.queues = state.queues.filter((q) => identities.has(q.cookieStoreId));
  for (const q of state.queues) {
    // Tab ids change when Firefox restarts; the container does not, so it finds its tab again by that.
    const tab = tabs.find((t) => t.id === q.tabId && t.cookieStoreId === q.cookieStoreId) ?? tabs.find((t) => t.cookieStoreId === q.cookieStoreId);
    q.tabId = tab?.id ?? null;
    q.batch = false;
    q.readAt = 0;
    q.status = !tab ? 'closed' : tab.hidden ? 'held' : 'open';
  }
  if (!(await tabExists(state.homeTabId))) state.homeTabId = null;
  if (state.windowId != null) await browser.windows.get(state.windowId).catch(() => { state.windowId = null; });
  changed();
})();
