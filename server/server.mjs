// The alarm server: watches Binance for the alerts of Blood Charts, and sends a phone message through ntfy
// when one goes off, also while the app is closed. Everyone runs their own. Needs Node 22 or newer and
// nothing else. `node server.mjs` runs it, and `node server.mjs link` shows how to connect to it.
import http from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MINUTE, MOST_ALERTS, check, isContract, isStock, merge, message, readAlerts, readGone, share, waits, wireName } from "./rules.mjs";

/** What config.json can change. The key and the topic are made up on the first run. */
const DEFAULTS = {
  port: 8787,
  /** Empty listens on every address of this computer, which Docker needs. */
  host: "",
  ntfy: "https://ntfy.sh",
  ntfy_token: "",
  spot: { rest: "https://api.binance.com/api/v3", live: "wss://stream.binance.com:9443" },
  contracts: { rest: "https://fapi.binance.com/fapi/v1", live: "wss://fstream.binance.com/market" },
  retryMs: 1000,
  staleMs: 45_000,
};
const PAGE = 1000;
const MOST_WAIT_MS = 60_000;
/** How far back missed minutes are looked at, as in the app. */
const MOST_BACK_MS = 20_000 * MINUTE;
const MOST_BODY = 200_000;
/** Most devices whose alerts are kept. */
const MOST_LISTS = 10;
/** A device that shared its alerts and wasn't heard of for this long doesn't count any more. */
const AWAY_MS = 30 * 24 * 60 * MINUTE;
/** Most wrong keys from one address in a minute, and most addresses that are counted. */
const MOST_WRONG = 20;
const MOST_ADDRESSES = 1000;
const CONNECTING = "connecting";

const log = (...x) => console.log(new Date().toISOString(), ...x);
const why = (e) => e?.cause?.code ?? e?.message ?? String(e);

/** Replaces a file in one step, so a crash or power cut leaves the old one or the new one. */
function writeWhole(file, value) {
  const fd = openSync(`${file}.new`, "w", 0o600);
  try { writeSync(fd, JSON.stringify(value, null, 1)); fsyncSync(fd); } finally { closeSync(fd); }
  renameSync(`${file}.new`, file);
}

/** The settings in `dir`, and whether this is the first run. */
function settings(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, "config.json");
  const first = !existsSync(file);
  if (first) writeWhole(file, { key: randomBytes(24).toString("hex"), topic: `charts-${randomBytes(12).toString("hex")}` });
  const cfg = { ...DEFAULTS, ...JSON.parse(readFileSync(file, "utf8")) };
  // Without them anyone could change the alerts, or read the messages.
  if (typeof cfg.key !== "string" || !/^[A-Za-z0-9_-]{16,200}$/.test(cfg.key)) throw new Error(`"key" in ${file} must be 16 to 200 letters, digits, - or _`);
  if (typeof cfg.topic !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(cfg.topic)) throw new Error(`"topic" in ${file} must be 1 to 64 letters, digits, - or _`);
  return { cfg, first };
}

const help = (cfg) => `
1. In the ntfy app on your phone, subscribe to this topic${cfg.ntfy === DEFAULTS.ntfy ? "" : ` on ${cfg.ntfy}`}:
   ${cfg.topic}
2. In Blood Charts, under Alerts, connect with this link. Put this computer's address in it:
   http://ADDRESS:${cfg.port}/#${cfg.key}

Keep both to yourself. The link lets anyone change your alerts, and the topic lets anyone read your messages.
`;

/** Follows the 1-minute candles of either the spot pairs or the contracts. */
class Feed {
  constructor(cfg, contracts, waiting, onMinute) {
    Object.assign(this, { cfg, contracts, waiting, onMinute });
    this.where = contracts ? cfg.contracts : cfg.spot;
    this.up = false; this.error = ""; this.unknown = [];
    this.done = false; this.poke = () => {};
  }

  /** Starts over with the current alerts. */
  refresh() { this.up = false; this.error = ""; this.stale = true; this.poke(); }
  stop() { this.done = true; this.poke(); }

  async run() {
    let wait = this.cfg.retryMs;
    while (!this.done) {
      this.stale = false;
      const alerts = this.waiting().filter((a) => isContract(a.symbol) === this.contracts);
      if (alerts.length === 0) {
        this.up = false; this.error = ""; this.unknown = [];
        await new Promise((r) => { this.poke = r; if (this.stale || this.done) r(); });
        wait = this.cfg.retryMs;
        continue;
      }
      let worked = false;
      try { await this.session(alerts, () => { worked = true; }); } catch (e) { if (!this.stale) this.error = why(e); }
      this.up = false;
      if (worked) wait = this.cfg.retryMs;
      if (this.stale || this.done) continue;
      log(this.contracts ? "contracts" : "spot", "reconnecting:", this.error);
      await new Promise((r) => {
        const timer = setTimeout(r, wait);
        this.poke = () => { clearTimeout(timer); r(); };
        if (this.stale || this.done) this.poke();
      });
      wait = Math.min(wait * 2, MOST_WAIT_MS);
    }
  }

  /** One connection. Ends when the alerts change, and throws when it breaks. */
  async session(alerts, worked) {
    const since = new Map();
    for (const a of alerts) since.set(a.symbol, Math.min(since.get(a.symbol) ?? Infinity, a.from_ms || Infinity));
    // Bitcoin trades all the time, so silence means a broken connection and not a quiet pair.
    const names = new Set([...since.keys(), this.contracts ? "BTCUSDT.P" : "BTCUSDT"]);
    const streams = [...names].map((n) => `${wireName(n).toLowerCase()}@kline_1m`).join("/");
    const ws = new WebSocket(`${this.where.live}/stream?streams=${streams}`);
    let held = [], over = false;
    let timer;
    const ended = new Promise((resolve, reject) => {
      this.poke = resolve;
      if (this.stale || this.done) resolve();
      let heard = Date.now();
      ws.onerror = (e) => reject(new Error(e.message || "connection failed"));
      ws.onclose = () => reject(new Error("closed by Binance"));
      ws.onmessage = (e) => {
        heard = Date.now();
        const m = this.minute(e.data);
        if (!m) return;
        if (held) held.push(m); else this.onMinute(...m);
      };
      timer = setInterval(() => { if (Date.now() - heard > this.cfg.staleMs) reject(new Error("Binance went quiet")); }, this.cfg.staleMs / 5);
    });
    ended.catch(() => {});
    try {
      const opened = new Promise((r) => { ws.onopen = r; });
      await Promise.race([opened, ended]);
      if (this.stale || this.done) return;
      // The stream is open and held back, so nothing falls between the missed minutes and the live ones.
      this.unknown = [];
      for (const [symbol, from] of since) {
        await Promise.race([this.missed(symbol, from, () => over), ended]);
        if (this.stale || this.done) return;
      }
      for (const m of held) this.onMinute(...m);
      held = null;
      this.up = true; this.error = "";
      worked();
      await ended;
    } finally {
      over = true;
      clearInterval(timer);
      ws.onmessage = ws.onerror = ws.onclose = null;
      ws.close();
    }
  }

  minute(text) {
    let k;
    try { k = JSON.parse(text)?.data?.k; } catch { return null; }
    const m = k && { open_ms: k.t, high: +k.h, low: +k.l, close: +k.c, closed: k.x === true };
    if (!m || ![m.open_ms, m.high, m.low, m.close].every(Number.isFinite)) return null;
    return [k.s + (this.contracts ? ".P" : ""), m];
  }

  /** Checks the minutes from `from` until now, oldest first, unless its session is over meanwhile. */
  async missed(symbol, from, over) {
    // Without a start there is nothing to catch up on, but this still finds a name Binance doesn't know.
    const some = Number.isFinite(from);
    if (some) from = Math.max(from, Date.now() - MOST_BACK_MS);
    while (!over()) {
      const r = await fetch(`${this.where.rest}/klines?symbol=${wireName(symbol)}&interval=1m&limit=${some ? `${PAGE}&startTime=${from}` : 1}`, { signal: AbortSignal.timeout(20_000) });
      if (r.status === 400) {
        await r.body?.cancel();
        if (over()) return;
        this.unknown.push(symbol);
        log("Binance doesn't know", symbol);
        return;
      }
      if (!r.ok) throw new Error(`Binance answered ${r.status}`);
      const rows = await r.json();
      if (!some || over()) return;
      rows.forEach((row, i) => {
        // A page that isn't full ends at the present, so its last minute can still change.
        const closed = rows.length === PAGE || i < rows.length - 1;
        this.onMinute(symbol, { open_ms: row[0], high: +row[2], low: +row[3], close: +row[4], closed });
      });
      if (rows.length < PAGE) return;
      from = rows.at(-1)[0] + MINUTE;
    }
  }
}

export async function start(dir) {
  const { cfg, first } = settings(dir);
  const file = path.join(dir, "state.json");
  /**
   * `shared` has the alerts that all devices share, the deleted ones, and when each device was last heard.
   * `lists` has those of each device with Blood Charts 1.6 or older, by its name, and `outbox` the messages
   * not sent yet.
   */
  const s = { lists: {}, shared: { alerts: [], gone: [], devices: {} }, outbox: [], ...(existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}) };
  let trouble = "";
  let done = false;
  // Another program may hold the file for a moment, and a disk may be full. Watching goes on meanwhile.
  let retry = null;
  function save() {
    clearTimeout(retry);
    try { writeWhole(file, s); } catch (e) {
      log("can't save yet:", why(e));
      if (!done) retry = setTimeout(save, cfg.retryMs);
    }
  }

  /** Sends one phone message, or throws saying why it didn't leave. */
  async function push(what, ms) {
    const r = await fetch(cfg.ntfy, {
      method: "POST",
      headers: { "content-type": "application/json", ...(cfg.ntfy_token ? { authorization: `Bearer ${cfg.ntfy_token}` } : {}) },
      body: JSON.stringify({ topic: cfg.topic, priority: 5, tags: ["bell"], ...what }),
      signal: AbortSignal.timeout(ms),
    });
    await r.body?.cancel();
    if (!r.ok) throw new Error(`ntfy answered ${r.status}`);
  }

  // Phone messages are saved before they are sent and removed after, so none is lost in between.
  let sending = null, hurry = () => {};
  function send() {
    hurry();
    sending ??= sendAll().finally(() => {
      sending = null;
      if (s.outbox.length > 0 && !done) send();
    });
  }
  async function sendAll() {
    let wait = cfg.retryMs;
    while (s.outbox.length > 0 && !done) {
      try {
        await push(s.outbox[0], 20_000);
        s.outbox.shift();
        save();
        trouble = "";
        wait = cfg.retryMs;
      } catch (e) {
        trouble = why(e);
        if (done) break;
        log("message not sent yet:", trouble);
        await new Promise((r) => {
          const timer = setTimeout(r, wait);
          hurry = () => { clearTimeout(timer); r(); };
        });
        wait = Math.min(wait * 2, MOST_WAIT_MS);
      }
    }
  }
  function tell(messages) {
    s.outbox.push(...messages);
    save();
    if (messages.length > 0) send();
  }

  // How far the alerts were checked is only saved every minute. After a crash that minute is checked again.
  function onMinute(symbol, m) {
    const fired = [];
    for (const a of everything()) if (a.symbol === symbol && check(a, m)) fired.push(a);
    if (fired.length === 0) return;
    for (const a of fired) log("went off:", a.symbol, a.tf, a.price);
    tell(fired.map((a) => message(a, Date.now())));
  }

  const everything = () => [...Object.values(s.lists).flat(), ...s.shared.alerts];
  const waiting = () => everything().filter(waits);
  const feeds = [new Feed(cfg, false, waiting, onMinute), new Feed(cfg, true, waiting, onMinute)];
  const beat = setInterval(save, MINUTE);

  /** Why some waiting alert in a list isn't covered now, or empty. The app shows this. */
  function uncovered(list) {
    const names = new Set(list.filter(waits).map((a) => a.symbol));
    for (const f of feeds) {
      if (![...names].some((n) => isContract(n) === f.contracts)) continue;
      if (!f.up) return f.error ? `it can't reach Binance (${f.error})` : CONNECTING;
      const gone = f.unknown.filter((n) => names.has(n));
      if (gone.length > 0) return `Binance doesn't know ${gone.join(", ")}`;
    }
    return trouble ? `it can't send messages (${trouble})` : "";
  }

  /** Changes the alerts with `work`, which returns those that still need a message, and has the feeds follow. */
  function change(work) {
    const watched = (f) => JSON.stringify(waiting().filter((a) => isContract(a.symbol) === f.contracts).map((a) => [a.id, a.made_ms, a.symbol, a.price, a.above, a.tf]));
    const before = feeds.map(watched);
    tell(work().map((a) => message(a, Date.now())));
    const changed = feeds.filter((f, i) => watched(f) !== before[i]);
    if (changed.length === 0) return;
    for (const f of changed) f.refresh();
    log("new alerts:", waiting().length, "waiting");
  }

  /**
   * An alert that has seen no price yet counts from the minute it was made in, not from the first price that
   * comes: that may be an old one that another alert missed. A device's clock may be ahead.
   */
  function begin(sent) {
    for (const a of sent) if (a.from_ms === 0 && !isStock(a.symbol)) a.from_ms = Math.floor(Math.min(a.made_ms || Infinity, Date.now()) / MINUTE) * MINUTE + MINUTE;
  }

  /** Takes the list of a device that doesn't share it. */
  function take(name, sent) {
    begin(sent);
    change(() => {
      const { alerts, news } = merge(Object.hasOwn(s.lists, name) ? s.lists[name] : [], sent);
      if (alerts.length > 0) s.lists[name] = alerts; else delete s.lists[name];
      return news;
    });
  }

  /** Takes what a device has into the shared list. Returns false when that has no room. */
  function takeShared(name, sent, deleted) {
    begin(sent);
    // The device may have been updated since it sent a list of its own.
    const old = Object.hasOwn(s.lists, name) ? merge(s.lists[name], sent) : { alerts: sent, news: [] };
    const { news, ...next } = share(s.shared, old.alerts, deleted);
    if (next.alerts.filter((a) => a.fired_ms === 0).length > MOST_ALERTS) return false;
    change(() => {
      delete s.lists[name];
      s.shared = { ...next, devices: { ...s.shared.devices, [name]: Date.now() } };
      return [...old.news, ...news];
    });
    return true;
  }

  /** Forgets a device. What it shared stays for the others, until the last one leaves. */
  function leave(name) {
    change(() => {
      delete s.lists[name];
      const devices = Object.entries(s.shared.devices).filter(([n, heard]) => n !== name && Date.now() - heard < AWAY_MS);
      s.shared = devices.length > 0 ? { ...s.shared, devices: Object.fromEntries(devices) } : { alerts: [], gone: [], devices: {} };
      return [];
    });
  }

  const key = Buffer.from(`Bearer ${cfg.key}`);
  const allowed = (req) => {
    const got = Buffer.from(req.headers.authorization ?? "");
    return got.length === key.length && timingSafeEqual(got, key);
  };
  /** The wrong keys of each address: how many, and when its minute ends. The oldest is first. */
  const tries = new Map();
  /** Counts a wrong key. Returns how many seconds that address has to wait, or 0. */
  function wrong(address) {
    const now = performance.now();
    for (const [a, t] of tries) { if (t.until > now) break; tries.delete(a); }
    let t = tries.get(address);
    if (!t) {
      if (tries.size >= MOST_ADDRESSES) tries.delete(tries.keys().next().value);
      tries.set(address, t = { count: 0, until: now + MINUTE });
    }
    return ++t.count > MOST_WRONG ? Math.ceil((t.until - now) / 1000) : 0;
  }
  async function body(req) {
    const parts = [];
    let size = 0;
    for await (const part of req) {
      size += part.length;
      if (size > MOST_BODY) throw new Error("too much data");
      parts.push(part);
    }
    return JSON.parse(Buffer.concat(parts).toString("utf8"));
  }

  async function handle(req, res) {
    // Any page may ask, because only the key opens anything, and a browser never sends that by itself.
    const open = { "access-control-allow-origin": "*", "cache-control": "no-store", "x-content-type-options": "nosniff" };
    const answer = (code, value, more = {}) => {
      // The rest of a request that is refused isn't read.
      res.writeHead(code, { ...open, "content-type": "application/json", ...(req.complete ? {} : { connection: "close" }), ...more });
      res.end(JSON.stringify(value));
    };
    if (req.method === "OPTIONS") {
      res.writeHead(204, { ...open, "access-control-allow-methods": "PUT, POST, DELETE", "access-control-allow-headers": "authorization, content-type", "access-control-allow-private-network": "true", "access-control-max-age": "600" });
      return res.end();
    }
    if (req.method === "GET" && req.url === "/") return answer(200, { name: "Blood Charts alarm server", license: "AGPL-3.0-only", source: "https://github.com/lilre11/bloodchart" });
    // The right key always gets in: behind a web server everyone may seem to have the same address.
    if (!allowed(req)) {
      const wait = wrong(req.socket.remoteAddress || "");
      return wait > 0 ? answer(429, { error: "too many tries" }, { "retry-after": `${wait}` }) : answer(401, { error: "the key is wrong" });
    }
    if (req.method === "POST" && req.url === "/test") {
      // It is tried once and not kept, so it can't arrive later. The app waits 10 seconds for the answer.
      try {
        await push({ title: "Blood Charts", message: "This is a test. Your alerts will arrive like this one." }, 7000);
      } catch (e) { return answer(200, { why: `it can't send messages (${why(e)})` }); }
      // Messages that got stuck can leave now too.
      if (s.outbox.length > 0) send();
      return answer(200, { why: "" });
    }
    const name = /^\/alerts\/([a-z0-9-]{1,40})$/.exec(req.url)?.[1];
    if (name && req.method === "DELETE") {
      leave(name);
      return answer(200, { why: "" });
    }
    if (name && req.method === "PUT") {
      let sent;
      try { sent = readAlerts(await body(req)); } catch (e) { return answer(400, { error: e.message }); }
      if (sent.length > 0 && !Object.hasOwn(s.lists, name) && Object.keys(s.lists).length >= MOST_LISTS) return answer(409, { error: `it already has ${MOST_LISTS} devices` });
      take(name, sent);
      // Connecting takes a few seconds. The app asks again then, because it may be about to close now.
      // What went off here isn't watched any more, even if the app doesn't know that yet.
      const text = uncovered(Object.hasOwn(s.lists, name) ? s.lists[name] : []);
      return answer(200, text === CONNECTING ? { why: "", busy: true } : { why: text });
    }
    const sharer = /^\/shared\/([a-z0-9-]{1,40})$/.exec(req.url)?.[1];
    if (sharer && req.method === "PUT") {
      let sent, deleted;
      try {
        const got = await body(req);
        sent = readAlerts(got, true);
        deleted = readGone(got);
      } catch (e) { return answer(400, { error: e.message }); }
      const uids = sent.map((a) => a.uid);
      if (!takeShared(sharer, sent, deleted)) return answer(409, { error: `it already has ${MOST_ALERTS} alerts` });
      const text = uncovered(s.shared.alerts);
      const gone = new Set(s.shared.gone);
      const both = { alerts: s.shared.alerts, gone: uids.filter((x) => gone.has(x)) };
      return answer(200, text === CONNECTING ? { why: "", busy: true, ...both } : { why: text, ...both });
    }
    answer(404, { error: "it doesn't know that question" });
  }

  // Not being able to save at all has to be noticed now.
  writeWhole(file, s);
  const server = http.createServer((req, res) => {
    handle(req, res).catch((e) => {
      log("a request failed:", why(e));
      if (res.headersSent) res.destroy(); else res.writeHead(500, { "access-control-allow-origin": "*" }).end();
    });
  });
  server.requestTimeout = 30_000;
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    if (cfg.host) server.listen(cfg.port, cfg.host, resolve); else server.listen(cfg.port, resolve);
  });
  log("started on port", server.address().port, "with", waiting().length, "alerts waiting");
  if (first) console.log(help(cfg));

  const runs = feeds.map((f) => f.run());
  if (s.outbox.length > 0) send();
  return {
    server,
    port: server.address().port,
    async stop() {
      done = true;
      clearInterval(beat);
      hurry();
      for (const f of feeds) f.stop();
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
      await Promise.all([...runs, sending]);
      save();
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.env.DATA || path.join(path.dirname(fileURLToPath(import.meta.url)), "data");
  if (process.argv[2] === "link") console.log(help(settings(dir).cfg));
  else {
    const app = await start(dir);
    for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => {
      // Everything that matters is saved already, so a slow answer isn't waited for.
      setTimeout(() => process.exit(0), 5000);
      app.stop().finally(() => process.exit(0));
    });
  }
}
