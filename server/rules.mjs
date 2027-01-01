// When an alert goes off. The same rules as pkg/alerts, so that the app and the server agree.

export const MINUTE = 60_000;
const HOUR = 60 * MINUTE, DAY = 24 * HOUR;
/** The timeframes that a closing alert can have. */
const FRAMES = { "1m": MINUTE, "3m": 3 * MINUTE, "5m": 5 * MINUTE, "15m": 15 * MINUTE, "30m": 30 * MINUTE, "1h": HOUR, "2h": 2 * HOUR, "4h": 4 * HOUR, "1d": DAY, "1w": 7 * DAY };
/** Weeks start on Monday, and time on a Thursday. */
const MONDAY = 4 * DAY;
/** The longest time without a trade after which the last price still counts as a candle's close. */
const QUIET = 4 * DAY;
/** Most alerts in one device's list, and most that wait in the shared one. */
export const MOST_ALERTS = 200;
/** Most alerts that went off and are kept in the shared list until someone dismisses them. */
const MOST_FIRED = 100;
/** Most deleted alerts that are remembered, and most that a device can tell of at once. */
const MOST_GONE = 2000;
const MOST_TOLD = 1000;
/** Most other things that are kept for all devices, the longest one, and how much they may be together. */
const MOST_KEPT = 3000;
const MOST_TEXT = 60_000;
const MOST_TEXTS = 4_000_000;
/** About how much one answer has of them. The device asks again for the rest. */
const ANSWER = 200_000;

const CONTRACT = ".P";
export const isContract = (name) => name.endsWith(CONTRACT);
/** The name Binance uses: Blood Charts ends a futures contract's name with ".P". */
export const wireName = (name) => (isContract(name) ? name.slice(0, -CONTRACT.length) : name);

/** Stocks come from Yahoo, so they are shared between devices but not watched here. */
export const isStock = (name) => /\.(IS|US)$/.test(name);
/** Whether prices can still set an alert off here. The line is gone while its drawing is deleted. */
export const waits = (a) => a.fired_ms === 0 && !isStock(a.symbol) && (a.tf === "" || a.line !== null);

/** The highest and lowest price that count in a 1-minute candle, or null for one already checked. */
function reach(a, m) {
  if (a.from_ms === 0) {
    if (m.closed) return null;
    a.from_ms = m.open_ms + MINUTE;
  }
  if (m.open_ms < a.from_ms - MINUTE) return null;
  // The minute the wait began in counts by its last price only: its high may be older than the wait.
  if (m.open_ms < a.from_ms) return [m.close, m.close];
  if (m.closed) a.from_ms = m.open_ms + MINUTE;
  return [m.high, m.low];
}

/** When the candle that `ms` is in opens. */
export function opening(ms, step) {
  const shift = step === 7 * DAY ? MONDAY : 0;
  return ms - ((ms - shift) % step);
}

/** The candles of the alert's timeframe that this 1-minute candle finishes: when each opened, and its close. */
function finished(a, m) {
  const out = [], step = FRAMES[a.tf];
  if (m.open_ms < a.from_ms) return out;
  const open = opening(m.open_ms, step);
  if (a.held_ms !== 0 && opening(a.held_ms, step) < open) {
    if (m.open_ms - a.held_ms <= QUIET) out.push([opening(a.held_ms, step), a.held]);
    a.held_ms = 0;
  }
  if (!m.closed) return out;
  a.from_ms = m.open_ms + MINUTE;
  if (a.from_ms === open + step) {
    out.push([open, m.close]);
    a.held_ms = 0;
  } else {
    a.held_ms = m.open_ms;
    a.held = m.close;
  }
  return out;
}

/** The price of an alert's line at a time. The same sum as `Drawing.edge` in pkg/chart. */
export function level(line, ms) {
  const { a_ms, a, b_ms, b, log } = line;
  const t = (ms - a_ms) / (b_ms - a_ms);
  return log && a > 0 && b > 0 ? a * Math.exp(Math.log(b / a) * t) : a + (b - a) * t;
}

/** Checks one 1-minute candle. Returns whether the alert goes off now. */
export function check(a, m) {
  if (!waits(a)) return false;
  if (!a.tf) {
    const r = reach(a, m);
    if (!r || !(a.above ? r[0] >= a.price : r[1] <= a.price)) return false;
    a.fired_ms = m.open_ms;
    return true;
  }
  const step = FRAMES[a.tf];
  for (const [open, close] of finished(a, m)) {
    // The chart shows a candle at its middle, so that is where the line counts.
    const at = level(a.line, open + step / 2);
    if (!(a.above ? close > at : close < at)) continue;
    a.price = at;
    a.fired_ms = open + step;
    return true;
  }
  return false;
}

const count = (n) => Number.isSafeInteger(n) && n >= 0;
const number = (n) => typeof n === "number" && Number.isFinite(n);

function readLine(l) {
  if (!l || !Number.isSafeInteger(l.a_ms) || !Number.isSafeInteger(l.b_ms) || l.a_ms === l.b_ms || !number(l.a) || !number(l.b)) return null;
  return { a_ms: l.a_ms, a: l.a, b_ms: l.b_ms, b: l.b, log: l.log === true };
}

const isUid = (x) => typeof x === "string" && /^[A-Za-z0-9._-]{1,80}$/.test(x);

/**
 * The alerts in what the app sent, or throws saying what is wrong with them. In a shared list they have a
 * `uid`, which is the same on every device, there can be stocks, and a line can be missing. `mine` is on
 * the device that knows best where its line is now, `made` on the one it was made on, and `on` names its
 * drawing.
 */
export function readAlerts(body, shared = false) {
  const list = body?.alerts;
  if (!Array.isArray(list)) throw new Error("alerts must be a list");
  if (list.length > MOST_ALERTS) throw new Error(`more than ${MOST_ALERTS} alerts`);
  return list.map((x, i) => {
    const a = { made_ms: 0, from_ms: 0, fired_ms: 0, tf: "", about: "", held_ms: 0, held: 0, on: "", ...x };
    const line = a.tf === "" ? null : readLine(a.line);
    const ok = [a.id, a.made_ms, a.from_ms, a.fired_ms, a.held_ms].every(count) && typeof a.above === "boolean"
      && typeof a.symbol === "string" && (/^[A-Z0-9]{1,30}(\.P)?$/.test(a.symbol) || (shared && /^[A-Z0-9-]{1,30}\.(IS|US)$/.test(a.symbol))) && number(a.price) && number(a.held)
      && typeof a.about === "string" && a.about.length <= 40
      && (a.tf === "" ? a.price > 0 : Object.hasOwn(FRAMES, a.tf) && (line || (shared && a.line === null)))
      && (!shared || (isUid(a.uid) && (a.on === "" || isUid(a.on))));
    if (!ok) throw new Error(`alert ${i} can't be read`);
    return { id: a.id, made_ms: a.made_ms, symbol: a.symbol, price: a.price, above: a.above, from_ms: a.from_ms, fired_ms: a.fired_ms, tf: a.tf, about: a.about, held_ms: a.held_ms, held: a.held, line, ...(shared ? { uid: a.uid, on: a.on, mine: a.mine === true, made: a.made === true } : {}) };
  });
}

/** The alerts that were deleted on a device, or throws. */
export function readGone(body) {
  const gone = body?.gone ?? [];
  if (!Array.isArray(gone) || gone.length > MOST_TOLD || !gone.every(isUid)) throw new Error("the deleted alerts can't be read");
  return gone;
}

// A closing alert's price is only known once it went off, and its line may be moved.
const same = (a, b) => a.id === b.id && a.made_ms === b.made_ms && a.symbol === b.symbol && a.above === b.above && a.tf === b.tf && (a.tf !== "" || a.price === b.price);

/** What to keep of an alert `m` here when a device sends it as `s`. */
function known(m, s, news) {
  if (m.fired_ms !== 0) return { price: m.price, from_ms: m.from_ms, fired_ms: m.fired_ms };
  if (s.fired_ms !== 0) {
    news.push(s);
    return {};
  }
  // Whoever checked further knows how the unfinished candle stands.
  return m.from_ms > s.from_ms ? { from_ms: m.from_ms, held_ms: m.held_ms, held: m.held } : {};
}

/**
 * Takes a device's list as the new one, but keeps what was already checked or fired here.
 * `news` are alerts the device saw go off before this did: they still need a message.
 */
export function merge(mine, sent) {
  const news = [];
  const alerts = sent.map((s) => {
    const m = mine.find((x) => same(x, s));
    return m ? { ...s, ...known(m, s, news) } : { ...s };
  });
  return { alerts, news };
}

/**
 * Takes what a device sent into the list that all of them share. An alert only leaves the list when a device
 * says that it was deleted: one that is missing from `sent` may be new to that device. Deleted ones are
 * remembered in `gone`, or a device that was away would bring them back.
 */
export function share(shared, sent, deleted) {
  const news = [];
  const gone = new Set(shared.gone);
  for (const uid of deleted) gone.add(uid);
  const all = new Map(shared.alerts.filter((a) => !gone.has(a.uid)).map((a) => [a.uid, a]));
  for (const { mine, made, ...s } of sent) {
    if (gone.has(s.uid)) continue;
    const m = all.get(s.uid);
    // Only a device that moved the drawing, or doesn't share it, knows where that is now. Whether its line is
    // straight on a log scale is as on the device that made the alert.
    const line = mine ? s.line : made && s.line && m?.line ? { ...m.line, log: s.line.log } : m?.line;
    all.set(s.uid, m ? { ...s, id: m.id, on: s.on || m.on || "", line, ...known(m, s, news) } : s);
  }
  const fired = [...all.values()].filter((a) => a.fired_ms !== 0).sort((a, b) => b.fired_ms - a.fired_ms);
  for (const a of fired.slice(MOST_FIRED)) all.delete(a.uid);
  return { alerts: [...all.values()], gone: [...gone].slice(-MOST_GONE), news };
}

/**
 * What a device says about the drawings, lists and layouts that all of them have, or throws. What a text
 * means is the app's business. Without one the thing was deleted there.
 */
export function readKept(body) {
  const { store = "", rev = 0, items = [] } = body ?? {};
  const ok = typeof store === "string" && count(rev) && Array.isArray(items) && items.length <= MOST_KEPT
    && items.every((x) => typeof x?.key === "string" && x.key.length > 0 && x.key.length <= 200 && (x.text === null || (typeof x.text === "string" && x.text.length <= MOST_TEXT)));
  if (!ok) throw new Error("what it shares can't be read");
  return { store, rev, items };
}

const size = (items) => [...items.values()].reduce((n, x) => n + x.text.length, 0);

/**
 * Takes a device's changes into what is kept: `items` by key, each with the `rev` of its last change, `gone`
 * with that of the last deletion, and the name of this `store`. The device says which `rev` it has seen. What
 * was changed after that isn't taken but sent back, so the app decides what becomes of both. Returns what is
 * kept next and the answer, or null when there is no room. `name` is for a store that has to start over.
 */
export function keep(kept, { store, rev, items }, name) {
  // A device that saw more than there is has to compare everything, or what was lost here would be deleted there.
  const id = store === kept.store && rev > kept.rev ? name : kept.store;
  const since = store === id ? rev : 0;
  const next = { store: id, rev: kept.rev, gone: kept.gone, items: new Map(kept.items) };
  const took = new Set();
  if (store === id) for (const { key, text } of items) {
    const has = next.items.get(key);
    if (has && has.rev > since && has.text !== text) continue;
    took.add(key);
    if (text === null) {
      if (next.items.delete(key)) next.gone = ++next.rev;
    } else if (has?.text !== text) next.items.set(key, { text, rev: ++next.rev });
  }
  if (next.items.size > Math.max(MOST_KEPT, kept.items.size) || size(next.items) > Math.max(MOST_TEXTS, size(kept.items))) return null;
  const news = [...next.items].filter(([key, x]) => x.rev > since && !took.has(key)).sort(([, a], [, b]) => a.rev - b.rev);
  let n = 0, room = ANSWER;
  while (n < news.length && (n === 0 || news[n][1].text.length <= room)) room -= news[n++][1].text.length;
  const more = n < news.length;
  const answer = { store: id, rev: more ? news[n - 1][1].rev : next.rev, more, took: [...took], items: news.slice(0, n).map(([key, x]) => ({ key, text: x.text })) };
  // Deleted things aren't remembered. All that are left say which those were.
  if (!more && next.gone > since) answer.keys = [...next.items.keys()];
  return { next, answer };
}

/** A price with the digits that matter. */
function show(n) {
  return n.toLocaleString("en-US", { maximumFractionDigits: n >= 1000 ? 2 : n >= 1 ? 4 : 10 });
}

function ago(ms) {
  const minutes = Math.round(ms / MINUTE);
  if (minutes < 120) return `${minutes} minutes`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} hours` : `${Math.round(hours / 24)} days`;
}

/** The phone message for an alert that went off. A `hidden` one doesn't say which. */
export function message(a, now, hidden = false) {
  const what = a.tf ? `${a.tf} closed ${a.above ? "above" : "below"} the ${a.about || "line"}, ${show(a.price)}` : `${a.above ? "rose" : "fell"} to ${show(a.price)}`;
  const late = now - a.fired_ms;
  const when = late > 3 * MINUTE ? `Late: this was about ${ago(late)} ago.` : "";
  if (hidden) return { title: "An alert went off", message: `${when} Open Blood Charts to see which one.`.trim() };
  return { title: `${a.symbol} ${what}`, message: when || "Your alert in Blood Charts went off." };
}
