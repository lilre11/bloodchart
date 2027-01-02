// The alarm server: watches Binance for the alerts of Blood Charts, and sends a phone message through ntfy
// when one goes off, also while the app is closed. Everyone runs their own. Needs Node 22 or newer and
// nothing else. `node server.mjs` runs it, `node server.mjs link` makes a link that connects one device, and
// `devices` and `remove NAME` show and remove those. `node setup.mjs` runs it too, and sets everything up.
import http from "node:http";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, writeSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MINUTE, MOST_ALERTS, check, isContract, isStock, keep, merge, message, readAlerts, readGone, readKept, share, waits, wireName } from "./rules.mjs";

/** What config.json can change. The topic is made up on the first run. */
const DEFAULTS = {
  port: 8787,
  /** Empty listens on every address of this computer. */
  host: "",
  /** Whether messages leave out which alert it was, because ntfy's server can read them. */
  private: false,
  /** Its https address, where phones reach it. `setup.mjs` finds it out. */
  address: "",
  /** The phone version, which opens when a phone scans the code in the app. */
  page: "https://bloodcharts.github.io/",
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
/** How long a link can be used. It only works once. */
const LINK_MS = 60 * MINUTE;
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
export function settings(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, "config.json");
  const first = !existsSync(file);
  // Only this computer can reach a new server, because others need https, and so something in front of it.
  if (first) writeWhole(file, { topic: `charts-${randomBytes(12).toString("hex")}`, host: "127.0.0.1", private: true });
  const cfg = { ...DEFAULTS, ...JSON.parse(readFileSync(file, "utf8")) };
  // In Docker the container's own address has to be open.
  cfg.host = process.env.ALARMS_HOST ?? cfg.host;
  // Servers set up before version 1.7 have one key for all devices, which those with an older app still use.
  if (cfg.key !== undefined && (typeof cfg.key !== "string" || !/^[A-Za-z0-9_-]{16,200}$/.test(cfg.key))) throw new Error(`"key" in ${file} must be 16 to 200 letters, digits, - or _`);
  if (typeof cfg.topic !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(cfg.topic)) throw new Error(`"topic" in ${file} must be 1 to 64 letters, digits, - or _`);
  return { cfg, first };
}

/** Changes some of the settings in `dir`. */
export function configure(dir, more) {
  settings(dir);
  const file = path.join(dir, "config.json");
  writeWhole(file, { ...JSON.parse(readFileSync(file, "utf8")), ...more });
}

const hash = (key) => createHash("sha256").update(key).digest();
const equal = (key, hex) => timingSafeEqual(hash(key), Buffer.from(hex, "hex"));

/**
 * Who may ask, in devices.json: the key of each device by its name, and the link that wasn't used yet. Only
 * their hashes, so the file lets nobody in. It is read for every request, so a change counts at once.
 */
const keysFile = (dir) => path.join(dir, "devices.json");
export function readKeys(dir) {
  const file = keysFile(dir);
  return { link: null, devices: {}, ...(existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}) };
}

/**
 * Makes the code for a new link, which takes the place of the one before. `by` is the device that asked for
 * it, or empty for a link made here. Only a PC that connected with one of those may ask for more, so what is
 * found on a lost phone can't let others in.
 */
export function newLink(dir, now = Date.now(), by = "") {
  const code = randomBytes(24).toString("hex");
  writeWhole(keysFile(dir), { ...readKeys(dir), link: { hash: hash(code).toString("hex"), until: now + LINK_MS, by } });
  return code;
}

/** Takes a device's key away. Returns whether it had one. */
export function removeDevice(dir, name) {
  const keys = readKeys(dir);
  if (!Object.hasOwn(keys.devices, name)) return false;
  delete keys.devices[name];
  if (keys.link?.by === name) keys.link = null;
  writeWhole(keysFile(dir), keys);
  return true;
}

const help = (cfg, code) => `
1. In the ntfy app on your phone, subscribe to this topic${cfg.ntfy === DEFAULTS.ntfy ? "" : ` on ${cfg.ntfy}`}:
   ${cfg.topic}
2. In Blood Charts, under Alerts, connect with this link. Put your https address in it:
   https://ADDRESS/#${code}
   On this computer itself, http://127.0.0.1:${cfg.port}/#${code} works too.

The link connects one device, within an hour. For the next one, run "node server.mjs link" again.
Keep both to yourself. Until the link is used it lets anyone see and change your alerts, and the topic lets
anyone read your messages.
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
   * `shared` has the alerts that all devices share and the deleted ones, and `heard` when each device was.
   * `lists` has those of each device with Blood Charts 1.6 or older, by its name, and `outbox` the messages
   * not sent yet.
   */
  const s = { lists: {}, shared: { alerts: [], gone: [] }, heard: {}, outbox: [], ...(existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}) };
  let trouble = "";
  let done = false;
  // Another program may hold the file for a moment, and a disk may be full. Watching goes on meanwhile.
  function saver(file, value) {
    let retry = null;
    return function save() {
      clearTimeout(retry);
      try { writeWhole(file, value()); } catch (e) {
        log("can't save yet:", why(e));
        if (!done) retry = setTimeout(save, cfg.retryMs);
      }
    };
  }
  const save = saver(file, () => s);

  /** The drawings, lists and layouts that all devices have. They only change when a device says so. */
  const keptFile = path.join(dir, "kept.json");
  const nothing = () => ({ store: randomBytes(8).toString("hex"), rev: 0, gone: 0, items: new Map() });
  let kept = nothing();
  if (existsSync(keptFile)) {
    const was = JSON.parse(readFileSync(keptFile, "utf8"));
    kept = { ...was, items: new Map(was.items) };
  }
  const saveKept = saver(keptFile, () => ({ ...kept, items: [...kept.items] }));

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
    tell(fired.map((a) => message(a, Date.now(), cfg.private)));
  }

  const everything = () => [...Object.values(s.lists).flat(), ...s.shared.alerts];
  const waiting = () => everything().filter(waits);
  const feeds = [new Feed(cfg, false, waiting, onMinute), new Feed(cfg, true, waiting, onMinute)];
  const beat = setInterval(() => { tidy(); save(); }, MINUTE);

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
    tell(work().map((a) => message(a, Date.now(), cfg.private)));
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
    const { news, ...next } = share(s.shared, sent, deleted);
    if (next.alerts.filter((a) => a.fired_ms === 0).length > MOST_ALERTS) return false;
    change(() => {
      s.shared = next;
      s.heard[name] = Date.now();
      return news;
    });
    return true;
  }

  /** Forgets devices that have no key any more. What they shared stays, until the last one is gone. */
  function tidy() {
    let names;
    try { names = Object.keys(readKeys(dir).devices); } catch (e) { return log("can't read the devices:", why(e)); }
    for (const name of Object.keys(s.heard)) if (!names.includes(name)) delete s.heard[name];
    if (names.length === 0 && kept.items.size > 0) { kept = nothing(); saveKept(); }
    if (names.length === 0 && s.shared.alerts.length + s.shared.gone.length > 0) change(() => { s.shared = { alerts: [], gone: [] }; return []; });
  }

  const keyOf = (req) => /^Bearer ([A-Za-z0-9_-]{16,200})$/.exec(req.headers.authorization ?? "")?.[1] ?? "";
  /** Who asks: the device with this key, `old` for the one key of older servers, or null. */
  function asker(key) {
    if (!key) return null;
    const device = Object.entries(readKeys(dir).devices).find(([, d]) => equal(key, d.hash));
    if (device) return { name: device[0], old: false };
    return cfg.key && equal(key, hash(cfg.key).toString("hex")) ? { name: "", old: true } : null;
  }
  const fits = (key) => {
    const { link } = readKeys(dir);
    return Boolean(key && link && link.until > Date.now() && equal(key, link.hash));
  };
  /** Gives the device that has the link a key of its own. Nothing else can come between here. */
  function welcome(key, name) {
    if (!fits(key)) return [401, { error: "the link was used or is too old" }];
    const { devices, link } = readKeys(dir);
    if (Object.hasOwn(devices, name)) return [409, { error: "it already has a device with that name" }];
    if (Object.keys(devices).length >= MOST_LISTS) return [409, { error: `it already has ${MOST_LISTS} devices` }];
    const own = randomBytes(32).toString("hex");
    writeWhole(keysFile(dir), { link: null, devices: { ...devices, [name]: { hash: hash(own).toString("hex"), since: Date.now(), adds: !link.by && name.startsWith("pc-") } } });
    log("connected:", name);
    return [200, { why: "", key: own, messages: `${cfg.ntfy.replace(/\/+$/, "")}/${cfg.topic}` }];
  }
  /** Makes a link for a phone, which a PC or a browser on one shows as a code to scan. */
  function invite(name) {
    const { devices } = readKeys(dir);
    if (!devices[name]?.adds) return [403, { error: "only a PC that was connected with a link from the server itself can add a phone" }];
    if (Object.keys(devices).length >= MOST_LISTS) return [409, { error: `it already has ${MOST_LISTS} devices` }];
    // `setup.mjs` may have changed them since the start.
    const { address, page } = settings(dir).cfg;
    return [200, { why: "", key: newLink(dir, Date.now(), name), address, page, devices: Object.keys(devices).length }];
  }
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
    const key = keyOf(req);
    const joins = req.method === "POST" && req.url === "/join" && fits(key);
    const who = joins ? null : asker(key);
    if (!joins && !who) {
      const wait = wrong(req.socket.remoteAddress || "");
      return wait > 0 ? answer(429, { error: "too many tries" }, { "retry-after": `${wait}` }) : answer(401, { error: "the key is wrong" });
    }
    if (joins) {
      let name;
      try { name = (await body(req))?.name; } catch (e) { return answer(400, { error: e.message }); }
      if (typeof name !== "string" || !/^[a-z0-9-]{1,40}$/.test(name)) return answer(400, { error: "the device has no name" });
      return answer(...welcome(key, name));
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
    if (req.method === "POST" && req.url === "/invite" && who.name) return answer(...invite(who.name));
    const name = /^\/alerts\/([a-z0-9-]{1,40})$/.exec(req.url)?.[1];
    if (name && req.method === "DELETE" && (who.old || who.name === name)) {
      // Older apps have a list, and the others a key.
      if (who.old) take(name, []);
      else {
        removeDevice(dir, name);
        tidy();
        save();
        log("disconnected:", name);
      }
      return answer(200, { why: "" });
    }
    if (name && req.method === "PUT" && who.old) {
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
    // For the old key this is a server that doesn't share, and so the app goes on as before.
    if (sharer && sharer === who.name && req.method === "PUT") {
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
      const both = { alerts: s.shared.alerts, gone: uids.filter((x) => gone.has(x)), devices: Object.keys(readKeys(dir).devices).length, kept: `${kept.store}.${kept.rev}` };
      return answer(200, text === CONNECTING ? { why: "", busy: true, ...both } : { why: text, ...both });
    }
    const keeper = /^\/kept\/([a-z0-9-]{1,40})$/.exec(req.url)?.[1];
    if (keeper && keeper === who.name && req.method === "PUT") {
      let got;
      try { got = readKept(await body(req)); } catch (e) { return answer(400, { error: e.message }); }
      const done = keep(kept, got, nothing().store);
      if (!done) return answer(409, { error: "it has no room for more" });
      const changed = done.next.rev !== kept.rev || done.next.store !== kept.store;
      kept = done.next;
      if (changed) saveKept();
      return answer(200, done.answer);
    }
    answer(404, { error: "it doesn't know that question" });
  }

  tidy();
  // Without the one key of older servers nobody can change the lists that came with it.
  if (!cfg.key) s.lists = {};
  // Not being able to save at all has to be noticed now.
  writeWhole(file, s);
  saveKept();
  const server = http.createServer((req, res) => {
    handle(req, res).catch((e) => {
      log("a request failed:", why(e));
      if (res.headersSent) res.destroy(); else res.writeHead(500, { "access-control-allow-origin": "*" }).end();
    });
  });
  server.requestTimeout = 30_000;
  await new Promise((resolve, reject) => {
    server.once("error", (e) => { clearInterval(beat); reject(e); });
    if (cfg.host) server.listen(cfg.port, cfg.host, resolve); else server.listen(cfg.port, resolve);
  });
  log("started on port", server.address().port, "with", waiting().length, "alerts waiting");
  if (first) console.log(help(cfg, newLink(dir)));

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
      saveKept();
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = process.env.DATA || path.join(path.dirname(fileURLToPath(import.meta.url)), "data");
  const [, , what, name] = process.argv;
  if (what === "link") console.log(help(settings(dir).cfg, newLink(dir)));
  else if (what === "devices") {
    const file = path.join(dir, "state.json");
    const heard = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).heard ?? {} : {};
    const day = (ms) => (ms ? new Date(ms).toLocaleString() : "never");
    const all = Object.entries(readKeys(dir).devices);
    for (const [n, d] of all) console.log(`${n}  connected ${day(d.since)}  last heard ${day(heard[n])}`);
    if (all.length === 0) console.log("No device is connected.");
  } else if (what === "remove") {
    const done = removeDevice(dir, name ?? "");
    console.log(done ? `${name} can't connect any more.` : `There is no device "${name ?? ""}". "node server.mjs devices" shows them.`);
    if (!done) process.exitCode = 1;
  } else if (what) {
    console.log("Use it with nothing, link, devices or remove NAME.");
    process.exitCode = 1;
  } else {
    const app = await start(dir);
    for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => {
      // Everything that matters is saved already, so a slow answer isn't waited for.
      setTimeout(() => process.exit(0), 5000);
      app.stop().finally(() => process.exit(0));
    });
  }
}
