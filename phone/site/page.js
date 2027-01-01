'use strict';
// The page around the program. `chart.wasm` is the same program as the Windows app: it decides what is
// on the screen and what to ask for. This paints it, passes on touches, and talks to the network.

const $ = (id) => document.getElementById(id);
const screen = $('screen'), box = $('field'), pen = screen.getContext('2d', { alpha: false });
/** The relay for Yahoo's prices, which a page can't ask for itself. `phone/build.sh` fills it in. */
const RELAY = 'https://relay.invalid';
const MINUTE = 60e3, DAY = 864e5, KEPT = 40;
const utf8 = new TextEncoder(), text8 = new TextDecoder();

// ---- The program ----

let wasm, at = 0, out = { at: 0, n: 0 }, bytes = { at: 0, n: 0 };

function alloc(n) {
  const p = wasm.blood_alloc(n, 16) >>> 0;
  if (!p) throw new Error('out of memory');
  return p;
}
/** Hands bytes to `use` as an address and a length. Numbers have to be a typed array. */
function lend(data, use) {
  const raw = typeof data === 'string' ? utf8.encode(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const p = alloc(raw.length || 1);
  new Uint8Array(wasm.memory.buffer, p, raw.length).set(raw);
  try { return use(p, typeof data === 'string' ? raw.length : data.length); } finally { wasm.blood_free(p, raw.length || 1); }
}
/** Reads a list that the program copies out, with more room when it needs that. */
function fetchOut(room, size, call) {
  for (;;) {
    const n = call(room.at, room.n) >>> 0;
    if (n <= room.n) return n;
    if (room.at) wasm.blood_free(room.at, room.n * size);
    room.n = n * 2;
    room.at = alloc(room.n * size);
  }
}

/** How wide the letters are for their size: regular ones, then bolder ones. */
function letters() {
  const all = [];
  for (const face of ['400', '600']) {
    pen.font = `${face} 100px system-ui, sans-serif`;
    for (let c = 32; c < 127; c++) all.push(pen.measureText(String.fromCharCode(c)).width / 100);
  }
  return new Float32Array(all);
}

/** Every clock change from 1970 until next year, as time and offset. */
function clocks() {
  const offset = (t) => -new Date(t).getTimezoneOffset() * MINUTE;
  const all = [0, offset(0)], end = Date.now() + 366 * DAY;
  for (let t = 0; t < end; t += 7 * DAY) {
    const was = all.at(-1);
    if (offset(t + 7 * DAY) === was) continue;
    let lo = t, hi = t + 7 * DAY;
    while (hi - lo > MINUTE) { const mid = lo + Math.floor((hi - lo) / 2 / MINUTE) * MINUTE; if (mid === lo) break; if (offset(mid) === was) lo = mid; else hi = mid; }
    all.push(hi, offset(hi));
  }
  return new Float64Array(all);
}

const store = {
  all() {
    const pairs = [];
    try {
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('charts.')) pairs.push(k.slice(7), localStorage.getItem(k)); }
      // What the page before this one saved, as long as this one hasn't.
      if (!pairs.length && localStorage.getItem('charts')) pairs.push('charts', localStorage.getItem('charts'));
    } catch { /* Private windows may keep nothing. */ }
    return pairs;
  },
  set(name, text) { try { localStorage.setItem(`charts.${name}`, text); } catch { say("This browser can't save any more"); } },
};

const say = (text) => lend(text, (p, n) => wasm.shared(at, p, n, Date.now()));

async function load() {
  const got = await fetch('chart.wasm');
  if (!got.ok) throw new Error('chart.wasm is missing');
  wasm = (await WebAssembly.instantiate(await got.arrayBuffer())).instance.exports;
  wasm.__wasm_call_ctors();
  const n = wasm.room(), room = alloc(n);
  at = alloc(16);
  new Uint8Array(wasm.memory.buffer, room, n).fill(0);
  const slot = new DataView(wasm.memory.buffer, at, 16);
  slot.setBigUint64(0, BigInt(room), true);
  slot.setBigUint64(8, 1n, true);
  lend(JSON.stringify(store.all()), (a, an) => lend(clocks(), (b, bn) => lend(letters(), (c, cn) => wasm.start(at, a, an, b, bn, c, cn, Date.now()))));
}

// ---- When to do something ----

let timer = 0, soon = 0;
/** A mouse or a trackpad is what the page is used with. With enough room it then looks as on Windows. */
const mouse = matchMedia('(hover: hover) and (pointer: fine)');
mouse.addEventListener('change', () => wake());
/** Lets the program work in `ms` milliseconds, or with the screen's next picture. */
function wake(ms = 0) {
  clearTimeout(timer);
  if (ms > 0 || document.hidden) timer = setTimeout(turn, ms);
  else if (!soon) soon = requestAnimationFrame(() => { soon = 0; turn(); });
}
function turn() {
  if (!wasm) return;
  const r = screen.getBoundingClientRect();
  if (r.width < 50 || r.height < 50) return;
  let next = wasm.frame(at, Math.round(r.width), Math.round(r.height), mouse.matches ? 1 : 0, Date.now()) >>> 0;
  if (next >= 1e6) {
    next -= 1e6;
    if (!document.hidden) paint(pen, 0, r.width, r.height, Math.min(devicePixelRatio || 1, 3));
    if (shown) write();
  }
  obey();
  wake(next);
}

// ---- Painting ----

const RECORD = 17, RECT = 1, TRI = 2, LINE = 3, CURVE = 4, ARC = 5, TEXT = 6, PLACE = 7;
const inks = new Map();
function ink(c) {
  let s = inks.get(c);
  if (!s) { s = `rgb(${c >>> 24} ${(c >>> 16) & 255} ${(c >>> 8) & 255} / ${((c & 255) / 255).toFixed(3)})`; inks.set(c, s); }
  return s;
}
const FONTS = ['400', '600'].map((face) => (size) => `${face} ${size}px system-ui, sans-serif`);

/** Lines of a text no wider than `width`, broken as `Letters.wrap` in phone/paint.blood does. */
function broken(g, text, width) {
  const lines = [], most = width + 0.5;
  for (const part of text.split('\n')) {
    let line = '';
    for (let word of part.split(' ')) {
      while (word && g.measureText(word).width > most) {
        let n = word.length - 1;
        while (n > 1 && g.measureText(word.slice(0, n)).width > most) n--;
        if (line) { lines.push(line); line = ''; }
        lines.push(word.slice(0, Math.max(n, 1)));
        word = word.slice(Math.max(n, 1));
      }
      if (line && g.measureText(`${line} ${word}`).width > most) { lines.push(line); line = word; } else line = line ? `${line} ${word}` : word;
    }
    lines.push(line);
  }
  return lines;
}

/** Paints the screen, or with `what` 1 the last picture. */
function paint(g, what, w, h, ratio) {
  const pw = Math.round(w * ratio), ph = Math.round(h * ratio);
  if (g.canvas.width !== pw || g.canvas.height !== ph) { g.canvas.width = pw; g.canvas.height = ph; }
  const n = fetchOut(out, 4, (p, room) => wasm.paint(at, what, p, room));
  const words = fetchOut(bytes, 1, (p, room) => wasm.words(at, what, p, room));
  const u = new Uint32Array(wasm.memory.buffer, out.at, n), f = new Float32Array(wasm.memory.buffer, out.at, n), t = new Uint8Array(wasm.memory.buffer, bytes.at, words);
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.fontKerning = 'none';
  g.textBaseline = 'alphabetic';
  g.save();
  let shift = 0, clip = '', style = '';
  for (let i = 0; i < n; i += RECORD) {
    const kind = u[i], a = i + 2;
    if (kind === PLACE) {
      g.restore();
      g.fillStyle = ink(u[i + 1]);
      g.fillRect(0, 0, f[a + 4], f[a + 5]);
      shift = f[a + 3];
      g.save();
      g.setTransform(ratio * f[a + 2], 0, 0, ratio * f[a + 2], ratio * f[a], ratio * f[a + 1]);
      g.save();
      clip = '';
      continue;
    }
    const limit = f[i + 15] < 0 ? '' : `${f[i + 13]} ${f[i + 14]} ${f[i + 15]} ${f[i + 16]}`;
    if (limit !== clip) {
      g.restore();
      g.save();
      g.fontKerning = 'none';
      g.textBaseline = 'alphabetic';
      clip = limit;
      if (limit) { g.beginPath(); g.rect(f[i + 13], f[i + 14], f[i + 15], f[i + 16]); g.clip(); }
    }
    if (kind === RECT) {
      const [x, y, rw, rh, round, border, ...each] = f.subarray(a, a + 10);
      // The corners differ only on a sheet, which is round at its top.
      const same = each.every((r) => r === round);
      if (u[i + 1] & 255) {
        g.fillStyle = ink(u[i + 1]);
        if (round > 0 || !same) { g.beginPath(); g.roundRect(x, y, rw, rh, same ? round : each); g.fill(); } else g.fillRect(x, y, rw, rh);
      }
      if (border > 0 && u[i + 12] & 255) {
        g.strokeStyle = ink(u[i + 12]);
        g.lineWidth = border;
        g.setLineDash([]);
        g.beginPath();
        g.roundRect(x + border / 2, y + border / 2, Math.max(rw - border, 0), Math.max(rh - border, 0), same ? Math.max(round - border / 2, 0) : each.map((r) => Math.max(r - border / 2, 0)));
        g.stroke();
      }
    } else if (kind === TRI) {
      // Neighbours of one colour are filled together, without lines between them.
      g.fillStyle = ink(u[i + 1]);
      g.beginPath();
      for (;;) {
        const b = i + 2;
        g.moveTo(f[b], f[b + 1]);
        g.lineTo(f[b + 2], f[b + 3]);
        g.lineTo(f[b + 4], f[b + 5]);
        g.closePath();
        if (i + RECORD < n && u[i + RECORD] === TRI && u[i + RECORD + 1] === u[i + 1] && same(f, i + 13, i + RECORD + 13)) i += RECORD; else break;
      }
      g.fill();
    } else if (kind === LINE || kind === CURVE || kind === ARC) {
      g.strokeStyle = ink(u[i + 1]);
      g.lineWidth = f[a + 6];
      g.setLineDash(f[a + 7] > 0 ? [f[a + 8], f[a + 7] - f[a + 8]] : []);
      g.lineCap = f[a + 9] ? 'round' : 'butt';
      g.lineJoin = 'round';
      g.beginPath();
      if (kind === ARC) g.arc(f[a], f[a + 1], f[a + 4], f[a + 2], f[a + 3], f[a + 3] < f[a + 2]);
      else if (kind === CURVE) { g.moveTo(f[a], f[a + 1]); g.quadraticCurveTo(f[a + 2], f[a + 3], f[a + 4], f[a + 5]); }
      else {
        let x = NaN, y = NaN;
        for (;;) {
          const b = i + 2;
          if (f[b] !== x || f[b + 1] !== y) g.moveTo(f[b], f[b + 1]);
          x = f[b + 4];
          y = f[b + 5];
          g.lineTo(x, y);
          const m = i + RECORD;
          if (m < n && u[m] === LINE && u[m + 1] === u[i + 1] && f[m + 8] === f[i + 8] && f[m + 9] === f[i + 9] && f[m + 10] === f[i + 10] && f[m + 11] === f[i + 11] && same(f, i + 13, m + 13)) i = m; else break;
        }
      }
      g.stroke();
    } else if (kind === TEXT) {
      const [x, y, rw, rh, size, from, len, align, bold, trim] = f.subarray(a, a + 10);
      const start = from + shift;
      const text = text8.decode(t.subarray(start, start + len));
      const font = FONTS[bold ? 1 : 0](size);
      if (g.font !== font) g.font = font;
      g.fillStyle = ink(u[i + 1]);
      g.textAlign = ['left', 'center', 'right'][align] || 'left';
      const tx = align === 1 ? x + rw / 2 : align === 2 ? x + rw : x;
      const line = 1.33 * size, base = trim ? line / 2 + 0.355 * size : 1.02 * size;
      let rows;
      if (!trim && (rh > 2.2 * size || text.includes('\n'))) rows = broken(g, text, rw);
      else {
        let shown = text;
        if (rw > 0 && g.measureText(text).width > rw + 1.5) {
          while (shown.length > 1 && g.measureText(`${shown}…`).width > rw + 1) shown = shown.slice(0, -1);
          shown += '…';
        }
        rows = [shown];
      }
      // Text stands in the middle of its height.
      const top = y + (rh - rows.length * line) / 2 + base;
      rows.forEach((row, k) => g.fillText(row, tx, top + k * line));
    }
  }
  g.restore();
}
const same = (f, a, b) => (f[a + 2] < 0 && f[b + 2] < 0) || (f[a] === f[b] && f[a + 1] === f[b + 1] && f[a + 2] === f[b + 2] && f[a + 3] === f[b + 3]);

// ---- Fingers and the keyboard ----

const DOWN = 0, MOVE = 1, UP = 2, LOST = 3;
const SHIFT = 1, CTRL = 2, ALT = 4;
const held = (e) => (e.shiftKey ? SHIFT : 0) | (e.ctrlKey || e.metaKey ? CTRL : 0) | (e.altKey ? ALT : 0);
function touch(what, list, e) {
  if (!wasm) return;
  const r = screen.getBoundingClientRect(), a = list[0] || { clientX: 0, clientY: 0 }, b = list[1] || a;
  wasm.touch(at, what, list.length, a.clientX - r.left, a.clientY - r.top, b.clientX - r.left, b.clientY - r.top, held(e), Date.now());
  if (what === UP) { turn(); write(); } else wake();
}
for (const [name, what] of [['touchstart', DOWN], ['touchmove', MOVE], ['touchend', UP], ['touchcancel', LOST]]) {
  screen.addEventListener(name, (e) => {
    e.preventDefault();
    // Something ends once the last finger is gone.
    if (what >= UP && e.touches.length) return;
    if (what === DOWN && e.touches.length > 2) return;
    touch(what, e.touches, e);
    // Nothing is under a finger that is gone.
    if (what >= UP) hover(0, e);
  }, { passive: false });
}
// A mouse is one finger while it is pressed, and otherwise shows the candle under it.
let pressed = false, right = false;
screen.addEventListener('mousedown', (e) => { right = e.button === 2; if (e.button === 0) { pressed = true; touch(DOWN, [e], e); } });
// Its right button asks about an alert. A finger that rests does so by itself, so then only the browser's menu is kept away.
screen.addEventListener('touchstart', () => { right = false; }, { passive: true });
screen.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (!right || !wasm) return;
  right = false;
  const r = screen.getBoundingClientRect();
  wasm.menu(at, e.clientX - r.left, e.clientY - r.top, Date.now());
  turn();
  write();
});
addEventListener('mousemove', (e) => { if (pressed) touch(MOVE, [e], e); });
addEventListener('mouseup', (e) => { if (pressed && e.button === 0) { pressed = false; touch(UP, [], e); if (e.target === screen) hover(1, e); } });
// Another window came in front while the button was down, so nothing says when it is let go.
addEventListener('blur', () => { if (pressed) { pressed = false; touch(LOST, [], {}); } });
function hover(on, e) {
  if (!wasm || pressed) return;
  const r = screen.getBoundingClientRect();
  wasm.hover(at, on, (e.clientX ?? 0) - r.left, (e.clientY ?? 0) - r.top, held(e), Date.now());
  wake();
}
screen.addEventListener('mousemove', (e) => hover(1, e));
screen.addEventListener('mouseleave', (e) => hover(0, e));
// Its wheel zooms the chart or moves a list, also over the box to write in. With Ctrl it stays the browser's.
for (const place of [screen, box]) {
  place.addEventListener('wheel', (e) => {
    if (e.ctrlKey || !wasm) return;
    e.preventDefault();
    const r = screen.getBoundingClientRect();
    // Some browsers count in lines or pages.
    wasm.wheel(at, e.clientX - r.left, e.clientY - r.top, e.deltaY * [1, 33, r.height][e.deltaMode], Date.now());
    wake();
  }, { passive: false });
}

/** Keyboards by the numbers of the program's `keyboard_for`: what to type, and what Enter is called. */
const BOARDS = [['text', 'done'], ['search', 'search'], ['decimal', 'done'], ['url', 'go']];
let shown = false, lifted = 0;
/** Moves the page up just enough for the box to stay above the phone's keyboard, or back. */
function lift() {
  const seen = window.visualViewport;
  const over = shown && seen ? box.getBoundingClientRect().bottom + lifted + 12 - seen.offsetTop - seen.height : 0;
  // Pinching the page also changes what is seen.
  const to = seen?.scale > 1.01 ? 0 : Math.max(Math.round(over), 0);
  if (to === lifted) return;
  lifted = to;
  $('room').style.transform = to ? `translateY(${-to}px)` : '';
}
window.visualViewport?.addEventListener('resize', lift);
window.visualViewport?.addEventListener('scroll', lift);
function putAway() { shown = false; box.hidden = true; lift(); }
/** Lays the phone's own text box over the one the program draws, so that the keyboard comes up. */
function write() {
  const spot = alloc(24), room = { at: 0, n: 0 };
  const n = fetchOut(room, 1, (p, most) => wasm.field(at, spot, 6, p, most));
  const [x, y, w, h, colour, kind] = new Float32Array(wasm.memory.buffer, spot, 6);
  const text = n ? text8.decode(new Uint8Array(wasm.memory.buffer, room.at, n - 1)) : '';
  wasm.blood_free(spot, 24);
  if (room.at) wasm.blood_free(room.at, room.n);
  if (!n) {
    if (shown) { shown = false; box.blur(); putAway(); }
    return;
  }
  Object.assign(box.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px`, backgroundColor: text ? `#${colour.toString(16).padStart(6, '0')}` : 'transparent' });
  if (box.value !== text) box.value = text;
  [box.inputMode, box.enterKeyHint] = BOARDS[kind] ?? BOARDS[0];
  if (!shown) { shown = true; box.hidden = false; }
  if (document.activeElement !== box) box.focus({ preventScroll: true });
  lift();
}
function typed(what) {
  if (!shown) return;
  lend(what ? '' : box.value, (p, n) => wasm.type_in(at, what, p, n, Date.now()));
  turn();
  if (what !== 2) write();
}
box.addEventListener('input', () => {
  // Turkish and many other keyboards for numbers have a comma, and the program reads a point.
  if (box.inputMode === 'decimal' && box.value.includes(',')) {
    const caret = box.selectionStart;
    box.value = box.value.replaceAll(',', '.');
    box.setSelectionRange(caret, caret);
  }
  typed(0);
});
box.addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  if (e.key === 'Enter') { e.preventDefault(); typed(1); } else if (e.key === 'Escape') { e.preventDefault(); press(KEYS.Escape); }
  // They go through what a search found.
  else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); press(KEYS[e.key]); }
});
// When another window comes in front, the box gets the keyboard back with this one.
box.addEventListener('blur', () => { if (shown && !(mouse.matches && !document.hasFocus())) { typed(2); putAway(); } });

/** The shortcuts of the Windows app: keys by the numbers that `Phone.key` knows, and letters by what is held with them. */
const KEYS = { Escape: 1, Delete: 2, Enter: 3, ' ': 4, ArrowUp: 5, ArrowDown: 6, ArrowRight: 7 };
const LETTERS = { [CTRL]: 'zy', [CTRL | SHIFT]: 'z', [ALT]: 'thjvcf', [ALT | SHIFT]: 'r', [CTRL | ALT]: 'hs' };
function press(kind, letter = '', mods = 0) {
  wasm.key(at, kind, letter ? letter.charCodeAt(0) : 0, mods, Date.now());
  turn();
  write();
}
addEventListener('keydown', (e) => {
  if (!$('picture').hidden) {
    if (e.key === 'Escape') { e.preventDefault(); shut(); }
    return;
  }
  if (!wasm || e.defaultPrevented || e.isComposing || /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) return;
  // AltGr writes characters, though it looks like Ctrl and Alt.
  if (e.getModifierState?.('AltGraph')) return;
  const mods = held(e);
  if (!mods && Object.hasOwn(KEYS, e.key)) { e.preventDefault(); press(KEYS[e.key]); return; }
  // Some keyboards need Shift for these.
  if (!(mods & ~SHIFT) && /^[/1-8]$/.test(e.key)) { e.preventDefault(); press(0, e.key); return; }
  // With Alt a Mac writes other characters, so then the place of the key counts.
  const letter = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : e.altKey && /^Key[A-Z]$/.test(e.code) ? e.code[3].toLowerCase() : '';
  // Everything else stays the browser's.
  if (letter && LETTERS[mods]?.includes(letter)) { e.preventDefault(); press(0, letter, mods); }
});

// ---- What the program asks for ----

/** Has a screen reader say something. Emptied first, or the same words again would pass unheard. */
let words = [];
function announce(text) {
  $('live').textContent = '';
  if (words.push(text) === 1) setTimeout(() => { $('live').textContent = words.join('. '); words = []; }, 50);
}

function obey() {
  const room = bytes;
  let n = 0;
  // The first call only says how much room it takes when that isn't enough.
  while ((n = fetchOut(room, 1, (p, most) => wasm.asks(at, p, most)))) {
    for (const x of JSON.parse(text8.decode(new Uint8Array(wasm.memory.buffer, room.at, n)))) {
      if (x.what === 'get') get(x);
      else if (x.what === 'send') send(x);
      else if (x.what === 'streams') lines[x.id].tune(x.url, x.list);
      else if (x.what === 'save') store.set(x.name, x.text);
      else if (x.what === 'title') document.title = x.text;
      else if (x.what === 'ring') navigator.vibrate?.([200, 100, 200]);
      else if (x.what === 'say') announce(x.text);
      else if (x.what === 'buzz') navigator.vibrate?.(10);
      else if (x.what === 'choose') choose(x.name);
      else if (x.what === 'backup') backup(x.name, x.text);
      else if (x.what === 'visit') { if (x.url.startsWith('ntfy://')) location.href = x.url; }
      else if (x.what === 'picture') picture(x.name, +x.list[0], +x.list[1]);
    }
  }
}

const answer = (id, status, text) => { lend(text, (p, n) => wasm.answer(at, id, status, p, n, Date.now())); wake(); };

/** Where to ask instead when Binance's first address can't be reached or refuses this country. */
const OTHER = [['https://api.binance.com', 'https://data-api.binance.vision']];
let spare = false;

async function ask(url) {
  const there = url.startsWith('https://query1.finance.yahoo.com') ? url.replace('https://query1.finance.yahoo.com', RELAY) : url;
  const r = await fetch(there, { signal: AbortSignal.timeout(20e3), cache: 'no-store', referrerPolicy: there.startsWith(RELAY) ? 'origin' : 'no-referrer' });
  return [r.status === 1 ? 500 : r.status, r.ok ? await r.text() : ''];
}

/** Asks the user's own alarm server something. `name` is the method, `text` the body and `list` has the key. */
async function send({ id, url, name, text, list }) {
  let got = [0, ''];
  try {
    const r = await fetch(url, { method: name, body: text || undefined, headers: { Authorization: `Bearer ${list[0]}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20e3), cache: 'no-store', referrerPolicy: 'no-referrer', credentials: 'omit', redirect: 'error' });
    got = [r.status, await r.text()];
  } catch { /* It can't be reached. */ }
  answer(id, got[0], got[1]);
}

async function get({ id, url, keep }) {
  const kept = keep && window.caches ? await caches.open('kept').catch(() => null) : null;
  const was = kept && await kept.match(url).catch(() => null);
  if (was) {
    const text = await was.text(), since = was.headers.get('kept');
    if (keep === 3 || (keep === 2 && Date.now() - +since < DAY)) {
      answer(id, 200, text);
      // The oldest in line goes first, so what is used goes to the back, still as old as it was.
      await kept.put(url, new Response(text, { headers: { kept: since } })).catch(() => {});
      return;
    }
    if (keep === 1) answer(id, 1, text);
  }
  if (keep === 3) return answer(id, 0, '');
  const [first, second] = OTHER[0];
  const has = url.startsWith(first), swap = (u) => u.replace(first, second);
  let got;
  try { got = await ask(has && spare ? swap(url) : url); } catch { got = [0, '']; }
  if (has && !spare && navigator.onLine && [0, 403, 451].includes(got[0])) {
    try { const again = await ask(swap(url)); if (again[0] === 200) { spare = true; got = again; } } catch { /* Then the first answer stands. */ }
  }
  answer(id, got[0], got[1]);
  if (!kept || got[0] !== 200) return;
  try {
    await kept.put(url, new Response(got[1], { headers: { kept: `${Date.now()}` } }));
    const all = await kept.keys();
    for (const old of all.slice(0, Math.max(0, all.length - KEPT))) await kept.delete(old);
  } catch { /* Without room nothing is kept. */ }
}

/** One connection to Binance, for spot pairs or for futures. */
class Line {
  constructor(kind) { this.kind = kind; this.url = ''; this.want = []; this.has = []; this.socket = null; this.wait = 1000; this.ids = 0; this.later = 0; this.changes = 0; }
  tune(url, names) {
    this.url = url;
    this.want = names;
    if (!names.length) return this.stop();
    if (!this.socket) return this.open();
    // Binance closes a connection that says more than 5 things a second.
    clearTimeout(this.changes);
    this.changes = setTimeout(() => this.change(), 120);
  }
  change() {
    if (this.socket?.readyState !== 1) return;
    const add = this.want.filter((x) => !this.has.includes(x)), drop = this.has.filter((x) => !this.want.includes(x));
    for (const [method, params] of [['SUBSCRIBE', add], ['UNSUBSCRIBE', drop]]) if (params.length) this.socket.send(JSON.stringify({ method, params, id: ++this.ids }));
    this.has = [...this.want];
  }
  stop() {
    clearTimeout(this.later);
    clearTimeout(this.changes);
    clearInterval(this.watch);
    const s = this.socket;
    this.socket = null;
    if (s) { s.onopen = s.onmessage = s.onclose = null; s.close(); }
  }
  open() {
    this.stop();
    if (!this.want.length) return;
    const names = this.want, base = spare || this.spare ? this.url.replace('wss://stream.binance.com:9443', 'wss://data-stream.binance.vision') : this.url;
    const s = this.socket = new WebSocket(`${base}?streams=${names.join('/')}`);
    let heard = Date.now(), opened = false;
    const up = (is) => { wasm.stream(at, this.kind, is, Date.now()); wake(); };
    s.onopen = () => { opened = true; heard = Date.now(); this.wait = 1000; this.has = names; up(1); this.change(); };
    s.onmessage = (e) => { heard = Date.now(); lend(e.data, (p, n) => wasm.live(at, this.kind, p, n, Date.now())); wake(); };
    s.onclose = () => {
      this.stop();
      if (!opened) this.spare = !this.spare;
      up(0);
      this.later = setTimeout(() => this.open(), this.wait);
      this.wait = Math.min(this.wait * 2, 30e3);
    };
    // A quiet connection may be dead: it has to answer a question.
    this.watch = setInterval(() => {
      const quiet = Date.now() - heard;
      if (quiet > 45e3 || (!opened && quiet > 15e3)) { s.onclose(); return; }
      if (opened && quiet > 25e3 && s.readyState === 1) s.send(JSON.stringify({ method: 'LIST_SUBSCRIPTIONS', id: ++this.ids }));
    }, 10e3);
  }
}
const lines = [new Line(0), new Line(1)];

// Phones stop a page that isn't shown, and its connections with it.
let hid = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hid = Date.now(); return; }
  if (Date.now() - hid > 5000) for (const x of lines) if (x.want.length) x.open();
  wake();
});
addEventListener('online', () => { for (const x of lines) if (x.want.length) x.open(); });
addEventListener('resize', () => { wake(); setTimeout(() => { if (shown) write(); }, 100); });

// ---- Files and pictures ----

/** The kinds of files, as `file_came` counts them. */
const KINDS = ['candles', 'script', 'backup'];
const TYPES = ['.csv,text/csv,text/plain', '.lua,text/plain,application/octet-stream', '.json,application/json'];
function choose(what) {
  const file = $('file'), kind = KINDS.indexOf(what);
  file.accept = TYPES[kind];
  file.value = '';
  file.onchange = () => take(file.files[0], kind);
  file.click();
}
async function take(f, kind) {
  if (!f || !wasm) return;
  if (f.size > 64e6) return say(`${f.name} is too big`), wake();
  try {
    const data = new Uint8Array(await f.arrayBuffer());
    lend(f.name, (a, an) => lend(data, (b, bn) => wasm.file_came(at, kind, a, an, b, bn, Date.now())));
  } catch { say(`${f.name} can't be opened`); }
  wake();
}
// Files can also be dropped on the page, which would otherwise leave for them.
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer?.files[0], name = f?.name ?? ''; take(f, /\.lua$/i.test(name) ? 1 : /\.json$/i.test(name) ? 2 : 0); });
/** Gives the user a file with everything that is saved. Phones may not have a place for downloads, so they share it. */
async function backup(name, text) {
  const file = new File([text], name, { type: 'application/json' });
  if (!mouse.matches && navigator.canShare?.({ files: [file] })) {
    try { return await navigator.share({ files: [file] }); } catch (e) { if (e.name === 'AbortError') return; }
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60e3);
  say('The backup is in your downloads');
  wake();
}

let photo = '';
function picture(name, w, h) {
  const g = document.createElement('canvas').getContext('2d', { alpha: false });
  paint(g, 1, w, h, 2);
  g.canvas.toBlob((blob) => {
    if (!blob) { say("Can't make the picture"); return wake(); }
    const file = new File([blob], name.replace(/[^\w .-]/g, '-'), { type: 'image/png' });
    URL.revokeObjectURL(photo);
    photo = URL.createObjectURL(blob);
    $('picture').querySelector('img').src = photo;
    $('get').href = photo;
    $('get').download = file.name;
    $('send').hidden = !navigator.canShare?.({ files: [file] });
    $('send').onclick = () => navigator.share({ files: [file] }).catch(() => {});
    if ($('picture').hidden) before = document.activeElement;
    $('picture').hidden = false;
    $('close').focus();
  }, 'image/png');
}
/** What had the keyboard before the picture opened. */
let before = null;
function shut() {
  $('picture').hidden = true;
  before?.focus?.({ preventScroll: true });
  before = null;
}
$('close').onclick = shut;
$('picture').onclick = (e) => { if (e.target === $('picture')) shut(); };

// ---- Start ----

/** What a scanned code has after the #. It leaves the address bar at once, and with it the history. */
function scanned() {
  const text = location.hash.slice(1);
  if (!text) return;
  history.replaceState(null, '', location.pathname + location.search);
  lend(text.slice(0, 1000), (p, n) => wasm.scanned(at, p, n, Date.now()));
  wake();
}

load().then(() => { addEventListener('hashchange', scanned); scanned(); note(''); try { localStorage.removeItem('last'); } catch { /* Nothing was kept. */ } turn(); }).catch((e) => note(`The charts can't start: ${e.message}`));
/** Says something in place of the charts, or that nothing is loading any more. */
function note(text) {
  $('note').classList.remove('busy');
  $('note').textContent = text;
}
if ('serviceWorker' in navigator && !['localhost', '127.0.0.1'].includes(location.hostname)) navigator.serviceWorker.register('sw.js').catch(() => {});
