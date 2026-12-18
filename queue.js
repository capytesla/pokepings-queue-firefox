'use strict';
/* Reads a waiting room page. Same rules as PokePings Launcher's src/main/queue.js. */

// Runs in the queue tab: the visible text, how far the waiting room's own progress bar is, and where the tab is.
const READ_PAGE = `(() => {
  const body = document.body;
  if (!body) return { text: '', progress: null, url: location.href };
  const text = body.innerText || body.textContent || '';
  const bar = document.querySelector('#MainPart_divProgressbar[aria-valuenow], [role="progressbar"][aria-valuenow]');
  const fill = document.querySelector('#MainPart_divProgressbar_Progress');
  let progress = bar ? Number(bar.getAttribute('aria-valuenow')) : NaN;
  if (!Number.isFinite(progress) && fill) progress = parseFloat(fill.style.width);
  return { text: text.length > 6000 ? text.slice(0, 6000) : text, progress: Number.isFinite(progress) ? progress : null, url: location.href };
})()`;

const clean = (value) => value.replace(/\s+/g, ' ').trim();

/**
 * null, or { kind: 'wait', text } (in line; the site's own estimate), { kind: 'early', seconds, starts } (the queue has
 * not started), { kind: 'turn' } (let in), { kind: 'check' } (the robot check: only the person answers it),
 * { kind: 'ended' } (the queue is over: sold out or closed).
 */
function parseQueue(raw) {
  if (typeof raw !== 'string' || !raw) return null;
  const text = raw.replace(/\r/g, '');
  if (/i['’]?m not a robot|verify (?:that )?you are (?:a )?human|confirm you are human/i.test(text)
    && !/estimated time to enter/i.test(text)) return { kind: 'check' };
  if (/the event has ended|sold out due to overwhelming demand|this (?:event|sale|queue) has (?:now )?(?:ended|closed)/i.test(text)) return { kind: 'ended' };
  if (/\bit['’]?s your turn\b|you['’]?re (?:now )?being redirected|you have \d+ minutes to complete your purchase/i.test(text)
    && !/when it['’]?s your turn/i.test(text)) return { kind: 'turn' };
  const wait = /(?:estimated time to enter|estimated wait time(?: is)?|your estimated wait time is)\s*:?[ \t]*\n?[ \t]*([^\n]{1,60})/i.exec(text);
  if (wait) {
    const value = clean(wait[1]).replace(/[.!]+$/, '');
    if (value && value.length <= 40 && /[a-z0-9]/i.test(value)) return { kind: 'wait', text: value };
  }
  if (/you['’]?re early|queue (?:for this product )?will (?:begin|start|open)|event will begin/i.test(text)) {
    const h = /(\d{1,3})\s*hours?/i.exec(text);
    const m = /(\d{1,3})\s*minutes?/i.exec(text);
    const s = /(\d{1,2})\s*seconds?/i.exec(text);
    const starts = /(?:event|queue) will (?:begin|start|open) at\s*:?\s*([^\n]{1,30})/i.exec(text);
    if (h || m || s) {
      const seconds = (Number(h?.[1] ?? 0) * 3600) + (Number(m?.[1] ?? 0) * 60) + Number(s?.[1] ?? 0);
      return { kind: 'early', seconds, starts: starts ? clean(starts[1]) : null };
    }
    if (starts) return { kind: 'early', seconds: null, starts: clean(starts[1]) };
  }
  return null;
}

/** parseQueue for what READ_PAGE returns; a queue that is waiting also carries its progress, 0 to 100. */
function readQueue(result) {
  const found = parseQueue(result?.text);
  const p = result?.progress;
  if (found?.kind === 'wait' && typeof p === 'number' && Number.isFinite(p)) found.progress = Math.round(Math.max(0, Math.min(100, p)));
  return found;
}

/** Minutes from the site's estimate: "27 minutes" is 27, "more than an hour" is 90, "less than a minute" is 0. */
function minutes(text) {
  if (!text) return Infinity;
  if (/less than a minute/i.test(text)) return 0;
  if (/more than an hour/i.test(text)) return 90;
  const h = /(\d+)\s*hours?/i.exec(text);
  const m = /(\d+)\s*min/i.exec(text);
  if (!h && !m) return Infinity;
  return Number(h?.[1] ?? 0) * 60 + Number(m?.[1] ?? 0);
}

/** A page on a waiting room (Queue-it), not the store itself. */
function isWaitingRoom(url) {
  try {
    const { hostname, pathname } = new URL(url);
    return hostname.startsWith('wr.') || hostname.endsWith('queue-it.net') || hostname === '127.0.0.1' || hostname === 'localhost'
      || /\/queue\b|\/waitingroom/i.test(pathname);
  } catch { return false; }
}

if (typeof module !== 'undefined') module.exports = { READ_PAGE, parseQueue, readQueue, minutes, isWaitingRoom };
