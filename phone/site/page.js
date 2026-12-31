'use strict';
// The page around the chart: prices from Binance, touch, and menus. What the chart looks like is
// worked out by `chart.wasm`, which is built from the same code as the Windows app.

const $ = (id) => document.getElementById(id);
const MINUTE = 60e3, DAY = 864e5, MONTH = 2629746e3;
const FRAMES = { '1m': MINUTE, '3m': 3 * MINUTE, '5m': 5 * MINUTE, '15m': 15 * MINUTE, '30m': 30 * MINUTE, '1h': 60 * MINUTE, '2h': 120 * MINUTE, '4h': 240 * MINUTE, '1d': DAY, '1w': 7 * DAY, '1M': MONTH };
const PAGE = 1000, MOST_BARS = 10000, MOST_SPECS = 4, MOST_WATCHED = 40, KEPT = 300, AXIS_W = 66, MOST_DRAWN = 20, MOST_ALERTS = 20;
const NAME = /^[A-Z0-9]+(\.P)?$/;

// ---- Settings, kept in the browser ----

const saved = (key) => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const keep = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* Private windows may keep nothing. */ } };

const set = { symbol: 'BTCUSDT', tf: '1h', watch: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'], specs: [], look: 0, log: false, percent: false, blood: false, drawings: [], alerts: [] };
{
  const was = saved('charts') || {};
  if (NAME.test(was.symbol)) set.symbol = was.symbol;
  if (Object.hasOwn(FRAMES, was.tf)) set.tf = was.tf;
  if (Array.isArray(was.watch)) set.watch = was.watch.filter((x) => NAME.test(x)).slice(0, MOST_WATCHED);
  if (Array.isArray(was.specs)) set.specs = was.specs.filter((x) => Number.isInteger(x?.kind) && typeof x.text === 'string').slice(0, MOST_SPECS);
  if ([0, 1, 2].includes(was.look)) set.look = was.look;
  set.log = was.log === true;
  set.percent = was.percent === true;
  set.blood = was.blood === true;
  const point = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);
  if (Array.isArray(was.drawings)) set.drawings = was.drawings.filter((d) => Number.isInteger(d?.id) && NAME.test(d.symbol) && [0, 1, 2].includes(d.shape) && point(d.a) && point(d.b));
  if (Array.isArray(was.alerts)) set.alerts = was.alerts.filter((a) => Number.isInteger(a?.id) && NAME.test(a.symbol) && Object.hasOwn(FRAMES, a.tf) && [a.from, a.fired, a.price].every(Number.isFinite) && typeof a.about === 'string' && (a.fired || set.drawings.some((d) => d.id === a.drawing)));
}
const store = () => keep('charts', { ...set, specs: set.specs.map(({ kind, text }) => ({ kind, text })) });

// ---- The chart's own code ----

const RECORD = 11, ROOM = 9000 * RECORD, TEXT_ROOM = 16384;
let wasm, slots, kinds = [];
/** Memory shared with the chart's code. The candles stay there between frames. */
const mem = { bars: 0, room: 0, written: -1 };

function alloc(bytes) {
  const at = wasm.blood_alloc(bytes, 16) >>> 0;
  if (!at) throw new Error('out of memory');
  return at;
}
const numbers = (at, n) => new Float64Array(wasm.memory.buffer, at, n);
const readText = (at, n) => new TextDecoder().decode(new Uint8Array(wasm.memory.buffer, at, n));

async function load() {
  const got = await fetch('chart.wasm');
  if (!got.ok) throw new Error('chart.wasm is missing');
  wasm = (await WebAssembly.instantiate(await got.arrayBuffer())).instance.exports;
  wasm.__wasm_call_ctors();
  slots = { out: alloc(ROOM * 8), text: alloc(TEXT_ROOM), specs: alloc(8 * 5 * (MOST_SPECS + 1)), zone: alloc(8 * 256), view: alloc(8 * 13), drawings: alloc(8 * 6 * (MOST_DRAWN + 1)), point: alloc(16) };
  const n = wasm.chart_indicators(slots.text, TEXT_ROOM) >>> 0;
  kinds = readText(slots.text, n).trimEnd().split('\n').map((line) => { const [name, text] = line.split('\t'); return { name, text: text || '' }; });
  set.specs = set.specs.filter((s) => settings(s.kind, s.text));
}

/** The five numbers for an indicator's typed settings, or null if they make no sense. */
function settings(kind, text) {
  const bytes = new TextEncoder().encode(text).slice(0, 100);
  new Uint8Array(wasm.memory.buffer, slots.text, bytes.length).set(bytes);
  const at = slots.specs + 8 * 5 * MOST_SPECS;
  return wasm.chart_settings(kind, slots.text, bytes.length, at, 5) ? [...numbers(at, 5)] : null;
}

// ---- Candles ----

/** What is on screen. `bars` holds [open time, open, high, low, close, volume] in time order. */
const now = { symbol: '', tf: '', bars: [], right: 0, per: 7, turn: 0, older: false, whole: false, day: 0, zone: [], zoned: '' };
const step = () => FRAMES[now.tf];
const nextOpen = (t) => {
  if (now.tf !== '1M') return t + step();
  const d = new Date(t);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
};

/** Joins two runs of candles in time order. `fresh` wins where both have one. */
function union(have, fresh) {
  const out = [];
  let i = 0, j = 0;
  while (i < have.length || j < fresh.length) {
    if (j === fresh.length || (i < have.length && have[i][0] < fresh[j][0])) out.push(have[i++]);
    else { if (i < have.length && have[i][0] === fresh[j][0]) i++; out.push(fresh[j++]); }
  }
  return out;
}

const contract = (name) => name.endsWith('.P');
const wire = (name) => name.replace('.P', '');
const rest = (name) => (contract(name) ? 'https://fapi.binance.com/fapi/v1' : 'https://api.binance.com/api/v3');

async function ask(url) {
  const r = await fetch(url, { signal: AbortSignal.timeout(15e3), cache: 'no-store' });
  if (r.status === 429 || r.status === 418) throw new Error('Binance is busy. Wait a minute.');
  if (!r.ok) throw new Error(`Binance answered ${r.status}`);
  return r.json();
}
async function candles(symbol, tf, limit, end, start) {
  const rows = await ask(`${rest(symbol)}/klines?symbol=${wire(symbol)}&interval=${tf}&limit=${limit}${end ? `&endTime=${end}` : ''}${start ? `&startTime=${start}` : ''}`);
  return rows.map((k) => [k[0], +k[1], +k[2], +k[3], +k[4], +k[5]]);
}

/** Takes in candles, and keeps the view on the ones it shows. */
function take(fresh) {
  if (!fresh.length) return;
  const n = now.bars.length, first = n ? now.bars[0][0] : 0;
  const following = !n || now.right >= n;
  const before = n ? fresh.findIndex((b) => b[0] >= first) : 0;
  now.bars = union(now.bars, fresh);
  mem.written = -1;
  const added = now.bars.length - n;
  const ahead = n ? (before < 0 ? fresh.length : before) : 0;
  if (!n) now.right = now.bars.length + 3;
  else now.right += ahead + (following ? added - ahead : 0);
  redraw();
}

/** One live candle. Returns false when some between it and the last one are missing. */
function tick(b) {
  const n = now.bars.length;
  if (!n) return true;
  const last = now.bars[n - 1][0];
  if (b[0] < last) return true;
  if (b[0] === last) { now.bars[n - 1] = b; if (mem.written === n) mem.written = n - 1; redraw(); return true; }
  if (b[0] > nextOpen(last)) return false;
  now.bars.push(b);
  if (now.right >= n) now.right++;
  redraw();
  return true;
}

function say(text) { if ($('note').textContent !== text) $('note').textContent = text; }

/** Opens a pair and timeframe. */
function open(symbol, tf) {
  const other = symbol !== now.symbol;
  Object.assign(now, { symbol, tf, bars: [], turn: now.turn + 1, older: false, whole: false, zoned: '' });
  if (other) now.day = 0;
  mem.written = -1;
  Object.assign(set, { symbol, tf });
  store();
  cross = null;
  speed = 0;
  stop();
  $('name').textContent = symbol;
  for (const b of $('frames').children) {
    b.setAttribute('aria-pressed', b.textContent === tf);
    if (b.textContent === tf) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  const last = saved('last');
  if (last?.symbol === symbol && last.tf === tf && Array.isArray(last.bars)) take(last.bars);
  say(now.bars.length ? 'Updating' : 'Loading');
  redraw();
  refresh();
  connect();
}

/** Loads the newest candles, and tries again while that fails. */
async function refresh(wait = 1000) {
  const turn = now.turn;
  try {
    const fresh = await candles(now.symbol, now.tf, PAGE);
    if (turn !== now.turn) return;
    // With a gap between them, the old ones would show a jump that never happened.
    if (now.bars.length && fresh.length && fresh[0][0] > nextOpen(now.bars.at(-1)[0])) now.bars = [];
    if (fresh.length < PAGE) now.whole = true;
    take(fresh);
    say(fresh.length ? '' : 'No candles');
    if (!now.day) quotes([now.symbol]).then((q) => { if (turn === now.turn && q[0]) { now.day = q[0].before; redraw(); } }).catch(() => {});
  } catch (e) {
    if (turn !== now.turn) return;
    say(`${navigator.onLine ? e.message.startsWith('Binance') ? e.message : "Can't reach Binance" : 'Offline'}${now.bars.length ? '. Prices may be old.' : ''}`);
    setTimeout(() => { if (turn === now.turn && !document.hidden) refresh(Math.min(wait * 2, 30e3)); }, wait);
  }
}

/** Loads older candles once the view gets near the first one. */
async function older() {
  if (now.older || now.whole || !now.bars.length || now.bars.length >= MOST_BARS) return;
  if (now.right - (chart.clientWidth - AXIS_W) / now.per > 60) return;
  now.older = true;
  const turn = now.turn;
  try {
    const got = await candles(now.symbol, now.tf, PAGE, now.bars[0][0] - 1);
    if (turn !== now.turn) return;
    if (got.length < PAGE) now.whole = true;
    take(got);
    now.older = false;
  } catch {
    setTimeout(() => { if (turn === now.turn) { now.older = false; redraw(); } }, 5000);
  }
}

// ---- Live prices ----

let socket, heard = 0, retry = 1000, again;

function hangUp() {
  clearTimeout(again);
  if (socket) { socket.onopen = socket.onmessage = socket.onclose = null; socket.close(); socket = null; }
}
function connect() {
  hangUp();
  if (document.hidden) return;
  const turn = now.turn, name = wire(now.symbol).toLowerCase();
  const at = contract(now.symbol) ? 'wss://fstream.binance.com/market' : 'wss://stream.binance.com:9443';
  const mine = socket = new WebSocket(`${at}/stream?streams=${name}@kline_${now.tf}/${name}@miniTicker`);
  heard = Date.now();
  mine.onopen = async () => {
    heard = Date.now();
    // What changed between loading the candles and now isn't in the stream.
    if (!now.bars.length) return;
    try {
      const fresh = await candles(now.symbol, now.tf, 20);
      if (turn !== now.turn || !fresh.length) return;
      if (now.bars.length && fresh[0][0] > now.bars.at(-1)[0]) refresh(); else { take(fresh); say(''); }
    } catch { /* The next message or reconnection sees to it. */ }
  };
  mine.onmessage = (m) => {
    heard = Date.now();
    retry = 1000;
    let d;
    try { d = JSON.parse(m.data).data; } catch { return; }
    if (d?.e === 'kline' && d.k.i === now.tf) { const k = d.k; if (!tick([k.t, +k.o, +k.h, +k.l, +k.c, +k.v])) refresh(); }
    else if (d?.e === '24hrMiniTicker') { now.day = +d.o; redraw(); }
  };
  mine.onclose = () => {
    if (socket !== mine) return;
    say(navigator.onLine ? 'Reconnecting' : 'Offline. Prices may be old.');
    again = setTimeout(connect, retry);
    retry = Math.min(retry * 2, 30e3);
  };
}

/** The last price, and the one a day before, of each name. */
async function quotes(names) {
  const out = [], spot = names.filter((x) => !contract(x));
  const row = (q, dot) => ({ name: q.symbol + dot, last: +q.lastPrice, before: +q.openPrice });
  const asks = names.filter(contract).map((x) => ask(`${rest(x)}/ticker/24hr?symbol=${wire(x)}`).then((q) => out.push(row(q, '.P'))));
  if (spot.length) asks.push(ask(`${rest('')}/ticker/24hr?type=MINI&symbols=${encodeURIComponent(JSON.stringify(spot))}`).then((all) => { for (const q of all) out.push(row(q, '')); }));
  const done = await Promise.allSettled(asks);
  if (!out.length && done.length) throw done.find((x) => x.reason)?.reason ?? new Error('no answer');
  return out;
}

// ---- Drawing ----

const chart = $('chart'), pen = chart.getContext('2d', { alpha: false });
let due = false, cross = null;
const redraw = () => { if (!due) { due = true; requestAnimationFrame(draw); } };

/** Shows the page in its theme's colours, which are in the style sheet. The chart's own code has its own. */
let back;
function dress() {
  document.documentElement.classList.toggle('blood', set.blood);
  back = getComputedStyle(document.documentElement).getPropertyValue('--back').trim();
  document.querySelector('meta[name=theme-color]').content = back;
}
dress();

const srgb = (v) => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
const inks = new Map();
function ink(o, i) {
  const key = `${o[i]},${o[i + 1]},${o[i + 2]},${o[i + 3]}`;
  let c = inks.get(key);
  if (!c) inks.set(key, c = `rgba(${srgb(o[i])},${srgb(o[i + 1])},${srgb(o[i + 2])},${o[i + 3].toFixed(3)})`);
  return c;
}

/** The clock changes between the first and last candle, as time and offset. */
function zone() {
  const { bars } = now, from = bars[0][0], to = bars.at(-1)[0] + 40 * DAY, key = `${from} ${bars.length > 1 ? Math.floor(to / DAY) : 0}`;
  if (now.zoned === key) return now.zone;
  now.zoned = key;
  now.zone = [];
  // Days and longer begin at midnight UTC everywhere.
  if (step() >= DAY) return now.zone;
  const offset = (t) => -new Date(t).getTimezoneOffset() * MINUTE;
  now.zone.push(from, offset(from));
  for (let at = from; at < to && now.zone.length < 254;) {
    const next = Math.min(at + 7 * DAY, to), was = now.zone.at(-1), after = offset(next);
    if (after !== was) {
      let lo = at, hi = next;
      while (hi - lo > MINUTE) { const mid = lo + Math.floor((hi - lo) / 2); if (offset(mid) === was) lo = mid; else hi = mid; }
      now.zone.push(Math.ceil(hi / MINUTE) * MINUTE, after);
    }
    at = next;
  }
  return now.zone;
}

/** Writes the candles, indicators and view where the chart's code reads them. Returns how it finds them. */
function prepare(w, h) {
  const { bars } = now, n = bars.length;
  if (n > mem.room) {
    if (mem.bars) wasm.blood_free(mem.bars, mem.room * 48);
    mem.room = n + PAGE;
    mem.bars = alloc(mem.room * 48);
    mem.written = -1;
  }
  const at = numbers(mem.bars, n * 6);
  for (let i = Math.max(mem.written, 0); i < n; i++) at.set(bars[i], i * 6);
  mem.written = n;
  const specs = set.specs.flatMap((s) => s.numbers ??= settings(s.kind, s.text));
  numbers(slots.specs, specs.length).set(specs);
  numbers(slots.view, 13).set([now.right, now.per, set.look, w, h, step(), +set.log, +set.percent, document.hidden ? 0 : Date.now(), +!!cross, cross?.[0] ?? 0, cross?.[1] ?? 0, +set.blood]);
  return [mem.bars, n * 6, slots.specs, specs.length];
}

/** Asks the chart's code what to paint. Returns its records and texts. */
function layout(w, h) {
  const shifts = zone();
  const from = prepare(w, h), drawn = mine().map((d) => flat(d, d.id === picked));
  // The one being placed isn't shown where it was, but up to the finger.
  if (placing) {
    const at = mine().findIndex((d) => d.id === placing.id);
    if (at >= 0) drawn.splice(at, 1);
    const to = cross && pointAt(...cross), a = placing.first ?? (placing.shape === 1 ? to : null);
    if (a) drawn.push(flat({ shape: placing.shape, a, b: to ?? a }, true));
  }
  numbers(slots.zone, shifts.length).set(shifts);
  numbers(slots.drawings, drawn.length * 6).set(drawn.flat());
  const count = wasm.chart_frame(...from, slots.drawings, drawn.length * 6, slots.zone, shifts.length, slots.view, 13, slots.out, ROOM, slots.text, TEXT_ROOM) >>> 0;
  return [numbers(slots.out, count * RECORD), new Uint8Array(wasm.memory.buffer, slots.text, TEXT_ROOM)];
}

function draw() {
  due = false;
  const dpr = window.devicePixelRatio || 1, W = chart.clientWidth, H = chart.clientHeight;
  const pw = Math.round(W * dpr), ph = Math.round(H * dpr);
  if (chart.width !== pw || chart.height !== ph) { chart.width = pw; chart.height = ph; }
  pen.setTransform(dpr, 0, 0, dpr, 0, 0);
  pen.fillStyle = back;
  pen.fillRect(0, 0, W, H);
  head();
  if (!wasm || !now.bars.length || W < 100 || H < 80) return;
  let o, texts;
  try { [o, texts] = layout(W, H); } catch (e) { console.error(e); say("This chart can't be drawn"); return; }
  if (!o.length) return;
  now.right = o[1];
  now.per = o[2];
  const w = o[3], full = o[4], decoder = new TextDecoder();
  pen.lineWidth = 1.5;
  pen.lineJoin = 'round';
  pen.textBaseline = 'middle';
  pen.font = '11px system-ui, sans-serif';
  let clip = '';
  const within = (top, bottom, key) => {
    if (clip === key) return;
    if (clip) pen.restore();
    clip = key;
    if (key) { pen.save(); pen.beginPath(); pen.rect(0, top, w, bottom - top); pen.clip(); }
  };
  for (let i = RECORD; i < o.length; i += RECORD) {
    const what = o[i], c = ink(o, i + 7);
    if (what === 1) {
      within(0, full, 'plot');
      pen.fillStyle = c;
      pen.beginPath(); pen.moveTo(o[i + 1], o[i + 2]); pen.lineTo(o[i + 3], o[i + 4]); pen.lineTo(o[i + 5], o[i + 6]); pen.fill();
    } else if (what === 2) {
      within(0, full, 'plot');
      pen.fillStyle = c;
      pen.fillRect(o[i + 1], o[i + 2], o[i + 3], o[i + 4]);
    } else if (what === 3) {
      within(o[i + 5], o[i + 6], `${o[i + 5]} ${o[i + 6]}`);
      pen.strokeStyle = c;
      pen.beginPath(); pen.moveTo(o[i + 1], o[i + 2]); pen.lineTo(o[i + 3], o[i + 4]);
      // The rest of the same line goes in one stroke.
      while (i + RECORD < o.length && o[i + RECORD] === 3 && o[i + RECORD + 1] === o[i + 3] && o[i + RECORD + 2] === o[i + 4] && ink(o, i + RECORD + 7) === c) { i += RECORD; pen.lineTo(o[i + 3], o[i + 4]); }
      pen.stroke();
    } else if (what === 4) {
      within(0, 0, '');
      pen.fillStyle = c;
      pen.fillRect(o[i + 1], o[i + 2], o[i + 3], o[i + 4]);
    } else {
      within(0, 0, '');
      pen.textAlign = o[i + 3] ? 'center' : 'left';
      const text = decoder.decode(texts.subarray(o[i + 5], o[i + 5] + o[i + 6]));
      // Legends lie over the candles, so they get a dark back to be readable.
      if (!o[i + 3] && o[i + 1] < w) { pen.fillStyle = back; pen.globalAlpha = .75; pen.fillRect(o[i + 1] - 4, o[i + 2] - 8, Math.min(pen.measureText(text).width, o[i + 4]) + 8, 16); pen.globalAlpha = 1; }
      pen.fillStyle = c;
      if (o[i + 4]) pen.fillText(text, o[i + 1], o[i + 2], o[i + 4]); else pen.fillText(text, o[i + 1], o[i + 2]);
    }
  }
  within(0, 0, '');
  older();
}

// ---- Drawings ----

const SHAPES = ['Line', 'Horizontal line', 'Rectangle'];
/** The drawing whose menu is open, and what is being placed: its shape, its id if it is there already, and its first point. */
let picked = 0, placing = null;
const mine = () => set.drawings.filter((d) => d.symbol === now.symbol);
const flat = (d, marked = false) => [d.shape, ...d.a, ...d.b, +marked];

/** The time and price at a place of the chart, or null. */
function pointAt(x, y) {
  const from = prepare(chart.clientWidth, chart.clientHeight);
  return wasm.chart_point(...from, slots.view, 13, x, y, slots.point, 2) ? [...numbers(slots.point, 2)] : null;
}
/** The drawing at a place of the chart, if any. */
function drawingAt(x, y) {
  const all = mine();
  if (!wasm || !now.bars.length || !all.length) return undefined;
  const from = prepare(chart.clientWidth, chart.clientHeight);
  numbers(slots.drawings, all.length * 6).set(all.flatMap((d) => flat(d)));
  return all[wasm.chart_hit(...from, slots.drawings, all.length * 6, slots.view, 13, x, y) - 1];
}
/** Where a drawing is at a time: its price, or a rectangle's top or bottom. */
function edge(d, above, ms) {
  numbers(slots.drawings, 6).set(flat(d));
  return wasm.chart_edge(slots.drawings, 6, +above, ms, +set.log);
}

function hint(text) { $('hint').hidden = !text; $('hint').firstElementChild.textContent = text; }
function place(shape, id = 0) {
  placing = { shape, id, first: null };
  cross = null;
  hint(shape === 1 ? 'Tap a price, or drag to aim' : 'Tap the first point, or drag to aim');
  redraw();
}
function stop() { placing = null; hint(''); redraw(); }

/** Puts a point of what is being placed on the chart. */
function put(x, y) {
  if (!wasm || !now.bars.length || x >= chart.clientWidth - AXIS_W) return;
  const p = pointAt(x, y), { shape, id, first } = placing;
  if (!p) return;
  if (shape !== 1 && !first) { placing.first = p; hint(shape ? 'Now the opposite corner' : 'Now the second point'); redraw(); return; }
  if (first && first[0] === p[0]) { hint('Choose another candle for the second point'); return; }
  const at = { a: first ?? p, b: p }, old = set.drawings.find((d) => d.id === id);
  if (old) Object.assign(old, at);
  else set.drawings.push({ id: newId(set.drawings), symbol: now.symbol, shape, ...at });
  store();
  stop();
}
// Not the highest one plus 1: an alert that went off may still name a deleted drawing.
const newId = (all) => Math.max(Date.now(), ...all.map((x) => x.id + 1));

function openDrawing(d) {
  picked = d.id;
  $('what').textContent = SHAPES[d.shape];
  const monthly = now.tf === '1M';
  for (const id of ['above', 'below']) {
    const above = id === 'above', box = $(id), has = () => set.alerts.find((a) => !a.fired && a.drawing === d.id && a.above === above && a.tf === now.tf);
    box.nextElementSibling.textContent = `Alert when ${now.tf} closes ${id} ${d.shape === 2 ? above ? 'its top' : 'its bottom' : 'it'}`;
    box.checked = !!has();
    box.disabled = monthly;
    box.onchange = () => {
      const old = has();
      if (old) set.alerts = set.alerts.filter((a) => a !== old);
      else if (set.alerts.filter((a) => !a.fired).length >= MOST_ALERTS) { box.checked = false; $('why').textContent = `That is the most alerts at once: ${MOST_ALERTS}`; return; }
      else set.alerts.push({ id: newId(set.alerts), symbol: now.symbol, tf: now.tf, drawing: d.id, above, about: d.shape === 2 ? 'rectangle' : 'line', from: Math.max(opening(Date.now(), now.tf), now.bars.at(-1)?.[0] ?? 0), fired: 0, price: 0 });
      store();
    };
  }
  $('why').textContent = monthly ? 'There are no closing alerts on 1M candles.' : 'It goes off once, at the end of a candle. For another timeframe, choose that first. Lines and rectangles go on past their ends.';
  $('again').onclick = () => { $('drawing').close(); place(d.shape, d.id); };
  $('delete').onclick = () => {
    set.drawings = set.drawings.filter((x) => x !== d);
    set.alerts = set.alerts.filter((a) => a.fired || a.drawing !== d.id);
    store();
    $('drawing').close();
  };
  show('drawing');
}
$('drawing').addEventListener('close', () => { picked = 0; redraw(); });
$('stop').onclick = stop;

// ---- Alerts ----

/** When the candle that `t` is in opens. Weeks start on Monday, and time on a Thursday. */
const opening = (t, tf) => t - (t - (tf === '1w' ? 4 * DAY : 0)) % FRAMES[tf];
const tries = new Map();
let judging = false;

/** Looks at the candles that finished since, for every alert that waits. */
async function judge() {
  if (judging || document.hidden || !wasm) return;
  judging = true;
  try {
    const late = set.alerts.filter((a) => !a.fired && Date.now() >= a.from + FRAMES[a.tf] + 1000);
    for (const key of new Set(late.map((a) => `${a.symbol} ${a.tf}`))) {
      const [symbol, tf] = key.split(' '), was = tries.get(key);
      if (was?.at > Date.now()) continue;
      const ours = () => set.alerts.filter((a) => !a.fired && a.symbol === symbol && a.tf === tf);
      try {
        const rows = await candles(symbol, tf, PAGE, 0, Math.min(...ours().map((a) => a.from)));
        // The newest one can still change, unless it should have ended a while ago.
        const done = rows.filter((k, i) => i + 1 < rows.length || Date.now() > k[0] + FRAMES[tf] + 30e3);
        for (const k of done) for (const a of ours()) if (k[0] >= a.from) settle(a, k);
        if (done.length) store();
        tries.set(key, { at: Date.now() + (done.length ? 0 : 3000), wait: 3000 });
      } catch {
        const wait = Math.min((was?.wait ?? 3000) * 2, 60e3);
        tries.set(key, { at: Date.now() + wait, wait });
      }
    }
  } finally { judging = false; }
}

/** Checks a finished candle against the drawing, where that is at the middle of the candle. */
function settle(a, k) {
  a.from = k[0] + FRAMES[a.tf];
  const d = set.drawings.find((x) => x.id === a.drawing), level = d ? edge(d, a.above, k[0] + FRAMES[a.tf] / 2) : NaN;
  if (!(a.above ? k[4] > level : k[4] < level)) return;
  a.fired = a.from;
  a.price = level;
  navigator.vibrate?.([200, 100, 200]);
  fired();
}

const cross_out = (label, onclick) => { const b = make('button', { textContent: '×', onclick }); b.setAttribute('aria-label', label); return b; };
const drop = (a) => { set.alerts = set.alerts.filter((x) => x !== a); store(); };
/** The alerts that went off, newest first, until they are put away. */
function fired() {
  const all = set.alerts.filter((a) => a.fired).sort((a, b) => b.fired - a.fired);
  const rows = all.slice(0, 3).map((a, i) => {
    const when = new Date(a.fired).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    const more = i === 2 && all.length > 3 ? ` (and ${all.length - 3} more)` : '';
    const go = make('button', { className: 'go', textContent: `${a.symbol} ${a.tf} closed ${a.above ? 'above' : 'below'} the ${a.about}, ${brief(a.price)}, ${when}${more}`, onclick: () => { if (a.symbol !== now.symbol || a.tf !== now.tf) open(a.symbol, a.tf); } });
    return make('li', {}, go, cross_out('Dismiss', () => { drop(a); fired(); }));
  });
  $('fired').replaceChildren(...rows);
  redraw();
}

const brief = (p) => (Number.isFinite(p) ? shown(+p.toPrecision(8)) : '');
function draws() {
  const full = mine().length >= MOST_DRAWN;
  $('shapes').replaceChildren(...SHAPES.map((name, shape) => make('button', { textContent: name, disabled: full, onclick: () => { $('draws').close(); place(shape); } })));
  const all = set.alerts.filter((a) => !a.fired);
  $('waiting').textContent = all.length ? 'Alerts' : '';
  $('alerts').replaceChildren(...all.map((a) => {
    const d = set.drawings.find((x) => x.id === a.drawing), level = d ? edge(d, a.above, opening(Date.now(), a.tf) + FRAMES[a.tf] / 2) : NaN;
    return make('li', {}, make('span', { textContent: `${a.symbol} ${a.tf} closes ${a.above ? 'above' : 'below'} ${brief(level)}` }), cross_out('Remove', () => { drop(a); draws(); }));
  }));
}

const shown = (p) => { const s = p.toFixed(p >= 1000 ? 2 : 8); return p >= 1000 ? s : s.replace(/0+$/, '').replace(/\.(\d?)$/, (_, d) => `.${d.padEnd(2, '0')}`); };
function moved(at, last, before) {
  const p = before > 0 ? (last / before - 1) * 100 : NaN;
  at.textContent = Number.isNaN(p) ? '' : `${p >= 0 ? '+' : ''}${p.toFixed(2)}%`;
  at.classList.toggle('up', p >= 0);
  at.classList.toggle('down', p < 0);
}
function head() {
  const last = now.bars.at(-1)?.[4];
  const text = last === undefined ? '' : shown(last);
  if ($('price').textContent !== text) $('price').textContent = text;
  moved($('day'), last ?? 0, last === undefined ? 0 : now.day);
  const rang = set.alerts.filter((a) => a.fired).length;
  document.title = (rang ? `(${rang} alert${rang > 1 ? 's' : ''}) ` : '') + (text ? `${text} ${now.symbol}` : 'Blood Charts');
  chart.setAttribute('aria-label', `${now.symbol} ${now.tf} chart${text ? `, last price ${text}` : ''}`);
}

// ---- Touch and mouse ----

const HOLD_MS = 350, SLOP = 8, LIFT = 48;
const fingers = new Map();
let hold, reading = false, moving = false, pinched = false, tapped = 0, speed = 0, coast = 0;

/** Zooms by `factor`, and brings what was at `x` to `to`. */
function zoom(factor, x, to = x) {
  const w = chart.clientWidth - AXIS_W, under = now.right - (w - x) / now.per;
  now.per = Math.min(80, Math.max(0.05, now.per * factor));
  now.right = under + (w - to) / now.per;
}
const newest = () => { now.right = now.bars.length + 3; speed = 0; redraw(); };
/** Puts the crosshair at a place. A finger would hide it, so there it goes above the finger. */
const read = (e) => { cross = [e.offsetX, Math.max(1, e.offsetY - (e.pointerType === 'mouse' ? 0 : LIFT))]; redraw(); };

function glide(t) {
  if (!speed) return;
  const ms = Math.min(50, t - coast);
  coast = t;
  now.right -= speed * ms / now.per;
  speed *= Math.exp(-ms / 325);
  if (Math.abs(speed) < 0.02) speed = 0; else requestAnimationFrame(glide);
  redraw();
}

chart.addEventListener('pointerdown', (e) => {
  if (e.button > 0) return;
  try { chart.setPointerCapture(e.pointerId); } catch { /* It has gone already. */ }
  fingers.set(e.pointerId, { x: e.offsetX, y: e.offsetY, x0: e.offsetX, y0: e.offsetY, t: e.timeStamp });
  speed = 0;
  clearTimeout(hold);
  moving = false;
  if (fingers.size === 1 && e.pointerType !== 'mouse') hold = setTimeout(() => { reading = true; navigator.vibrate?.(10); read(e); }, HOLD_MS);
  if (fingers.size > 1) {
    pinched = true;
    reading = false;
    if (placing) { cross = null; redraw(); }
  }
});
chart.addEventListener('pointermove', (e) => {
  const f = fingers.get(e.pointerId);
  if (!f) { if (e.pointerType === 'mouse') read(e); return; }
  if (reading) { read(e); return; }
  if (!moving && fingers.size === 1 && Math.hypot(e.offsetX - f.x0, e.offsetY - f.y0) < SLOP) return;
  clearTimeout(hold);
  // While something is being placed, one finger aims and two move the chart.
  if (placing && !pinched) { reading = true; read(e); return; }
  moving = true;
  if (fingers.size === 1) {
    const dx = e.offsetX - f.x, dt = Math.max(1, e.timeStamp - f.t);
    now.right -= dx / now.per;
    speed = speed * 0.6 + dx / dt * 0.4;
    if (e.pointerType === 'mouse') read(e);
  } else {
    const o = [...fingers].find(([id]) => id !== e.pointerId)[1];
    const apart = (x, y) => Math.max(30, Math.hypot(x - o.x, y - o.y));
    zoom(apart(e.offsetX, e.offsetY) / apart(f.x, f.y), (f.x + o.x) / 2, (e.offsetX + o.x) / 2);
    speed = 0;
  }
  Object.assign(f, { x: e.offsetX, y: e.offsetY, t: e.timeStamp });
  redraw();
});
function lift(e) {
  const f = fingers.get(e.pointerId);
  if (!f) return;
  fingers.delete(e.pointerId);
  clearTimeout(hold);
  if (fingers.size) { for (const o of fingers.values()) Object.assign(o, { x0: o.x, y0: o.y }); return; }
  const pinch = pinched;
  pinched = false;
  if (reading) {
    reading = false;
    if (!placing) return;
    const at = cross;
    if (e.pointerType !== 'mouse') cross = null;
    if (at && e.type !== 'pointercancel') put(...at); else redraw();
    return;
  }
  if (moving) {
    // A finger that stopped before it left doesn't throw the chart.
    if (e.type === 'pointercancel' || e.timeStamp - f.t > 60 || Math.abs(speed) < 0.1 || e.pointerType === 'mouse') speed = 0;
    else { coast = performance.now(); requestAnimationFrame(glide); }
    return;
  }
  if (e.type === 'pointercancel') return;
  if (placing) { if (!pinch) put(e.offsetX, e.offsetY); return; }
  const on = cross && e.pointerType !== 'mouse' ? undefined : drawingAt(e.offsetX, e.offsetY);
  if (on) { tapped = 0; openDrawing(on); return; }
  if (e.timeStamp - tapped < 300) { tapped = 0; newest(); } else tapped = e.timeStamp;
  if (cross && e.pointerType !== 'mouse') { cross = null; redraw(); }
}
chart.addEventListener('pointerup', lift);
chart.addEventListener('pointercancel', lift);
chart.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse' && !fingers.size && cross) { cross = null; redraw(); } });
chart.addEventListener('contextmenu', (e) => e.preventDefault());
chart.addEventListener('wheel', (e) => { e.preventDefault(); zoom(Math.exp(-e.deltaY / 500), e.offsetX); redraw(); }, { passive: false });

// ---- Pairs ----

const make = (tag, about = {}, ...inside) => { const e = Object.assign(document.createElement(tag), about); e.append(...inside); return e; };
let symbols = null, asking = null, poll, prices = new Map();

/** Every pair there is, busiest first, asked for once. */
function everything() {
  return asking ??= (async () => {
    const [spot, info, day] = await Promise.allSettled([ask(`${rest('')}/ticker/24hr?type=MINI&symbolStatus=TRADING`), ask(`${rest('.P')}/exchangeInfo`), ask(`${rest('.P')}/ticker/24hr`)]);
    if (spot.status === 'rejected') { asking = null; throw spot.reason; }
    const all = spot.value.map((q) => ({ name: q.symbol, turnover: +q.quoteVolume, last: +q.lastPrice, before: +q.openPrice }));
    if (info.value && day.value) {
      // Only contracts on stocks, ETFs, commodities and currencies: crypto has its spot pairs.
      const real = new Set(info.value.symbols.filter((x) => x.contractType === 'TRADIFI_PERPETUAL' && x.status === 'TRADING').map((x) => x.symbol));
      for (const q of day.value) if (real.has(q.symbol)) all.push({ name: `${q.symbol}.P`, turnover: +q.quoteVolume, last: +q.lastPrice, before: +q.openPrice });
    } else asking = null;
    const dollars = (x) => (wire(x.name).endsWith('USDT') ? 1 : 0);
    symbols = all.filter((x) => NAME.test(x.name)).sort((a, b) => dollars(b) - dollars(a) || b.turnover - a.turnover);
    for (const x of symbols) prices.set(x.name, x);
  })();
}

/** An exact name first, then names that start with the text, then those that contain it. */
function find(text) {
  const want = text.trim().toUpperCase(), rank = (n) => (n === want ? 0 : n.startsWith(want) ? 1 : n.includes(want) ? 2 : 3);
  const groups = [[], [], [], []];
  for (const s of symbols) groups[rank(s.name)].push(s.name);
  return groups.slice(0, 3).flat().slice(0, 30);
}

function fill(row, name) {
  const q = prices.get(name);
  row.querySelector('.last').textContent = q ? shown(q.last) : '';
  moved(row.querySelector('.move'), q?.last ?? 0, q?.before ?? 0);
}
function list() {
  const text = $('find').value.trim();
  const names = text ? (symbols ? find(text) : []) : set.watch;
  $('about').textContent = text ? (symbols ? (names.length ? '' : 'No pair matches') : 'Loading pairs') : names.length ? 'Watchlist' : 'Your watchlist is empty. Search for a pair and tap its star.';
  $('list').replaceChildren(...names.map((name) => {
    const go = make('button', { className: 'go', onclick: () => { $('pairs').close(); if (name !== now.symbol) open(name, now.tf); } }, make('b', { textContent: name }), make('span', { className: 'last' }), make('span', { className: 'move' }));
    const star = make('button', { className: 'star', textContent: '★', onclick: () => {
      const has = set.watch.includes(name);
      if (!has && set.watch.length >= MOST_WATCHED) { $('about').textContent = `The watchlist is full, at ${MOST_WATCHED} pairs`; return; }
      set.watch = has ? set.watch.filter((x) => x !== name) : [...set.watch, name];
      store();
      star.setAttribute('aria-pressed', !has);
    } });
    star.setAttribute('aria-label', `${name} in the watchlist`);
    star.setAttribute('aria-pressed', set.watch.includes(name));
    const row = make('li', {}, go, star);
    row.dataset.name = name;
    fill(row, name);
    return row;
  }));
}
/** Keeps the watchlist's prices fresh while it is open. */
async function watch() {
  clearTimeout(poll);
  if (!$('pairs').open || document.hidden) return;
  if (!$('find').value.trim() && set.watch.length) {
    try {
      for (const q of await quotes(set.watch)) prices.set(q.name, q);
      for (const row of $('list').children) fill(row, row.dataset.name);
    } catch { /* The next round tries again. */ }
  }
  clearTimeout(poll);
  poll = setTimeout(watch, 5000);
}
$('find').addEventListener('input', () => {
  list();
  if (!symbols && $('find').value.trim()) everything().then(list, () => { if ($('find').value.trim()) $('about').textContent = "Can't load the pairs. Type again to retry."; });
});
$('find').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('list').querySelector('.go')?.click(); } });
function openPairs() { $('find').value = ''; list(); show('pairs'); watch(); }

// ---- Indicators and looks ----

function tools() {
  $('used').replaceChildren(...set.specs.map((s, i) => {
    const kind = kinds[s.kind];
    const row = make('li', {}, make('span', { textContent: kind.name }));
    if (kind.text) {
      const box = make('input', { type: 'text', value: s.text, inputMode: 'decimal', autocomplete: 'off', oninput: () => {
        const got = settings(s.kind, box.value);
        box.setAttribute('aria-invalid', !got);
        if (got) { s.text = box.value; s.numbers = got; store(); redraw(); }
      } });
      box.setAttribute('aria-label', `Settings of ${kind.name}, such as ${kind.text}`);
      row.append(box);
    }
    const off = make('button', { textContent: 'Remove', onclick: () => { set.specs.splice(i, 1); store(); tools(); redraw(); } });
    off.setAttribute('aria-label', `Remove ${kind.name}`);
    row.append(off);
    return row;
  }));
  const full = set.specs.length >= MOST_SPECS;
  $('full').textContent = full ? `That is the most a phone has room for: ${MOST_SPECS}.` : set.specs.length ? 'Add another' : 'Add one';
  $('more').replaceChildren(...kinds.map((k, kind) => make('button', { textContent: k.name, disabled: full, onclick: () => { set.specs.push({ kind, text: k.text }); store(); tools(); redraw(); } })));
}

function looks() {
  for (const r of document.getElementsByName('look')) r.checked = +r.value === set.look;
  $('log').checked = set.log;
  $('percent').checked = set.percent;
  $('blood').checked = set.blood;
}
for (const r of document.getElementsByName('look')) r.onchange = () => { set.look = +r.value; store(); redraw(); };
for (const id of ['log', 'percent', 'blood']) $(id).onchange = () => { set[id] = $(id).checked; store(); dress(); redraw(); };

// ---- Menus and starting ----

function show(id) { cross = null; $(id).showModal(); redraw(); }
for (const d of document.querySelectorAll('dialog')) {
  d.querySelector('.close').onclick = () => d.close();
  d.addEventListener('click', (e) => { if (e.target === d && e.clientY < d.getBoundingClientRect().top) d.close(); });
}
$('pair').onclick = $('open-pairs').onclick = openPairs;
$('open-draws').onclick = () => { draws(); show('draws'); };
$('open-tools').onclick = () => { tools(); show('tools'); };
$('open-looks').onclick = () => { looks(); show('looks'); };

for (const tf of Object.keys(FRAMES)) $('frames').append(make('button', { textContent: tf, onclick: () => { if (tf !== now.tf) open(now.symbol, tf); } }));

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    // Nothing runs while nobody looks. The newest candles are kept for the next start.
    hangUp();
    if (now.bars.length) keep('last', { symbol: now.symbol, tf: now.tf, bars: now.bars.slice(-KEPT) });
  } else if (now.symbol) { retry = 1000; refresh(); connect(); watch(); judge(); }
});
addEventListener('online', () => { if (now.symbol) { retry = 1000; refresh(); connect(); } });
setInterval(() => {
  judge();
  if (document.hidden || !now.bars.length) return;
  // A connection can die without a word. Even a quiet pair says something within two minutes.
  if (socket && Date.now() - heard > 120e3) connect();
  redraw();
}, 1000);
new ResizeObserver(redraw).observe(chart);

load().then(() => { open(set.symbol, set.tf); fired(); judge(); }, (e) => { console.error(e); say("The chart can't start. Reload the page, or update your browser."); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
