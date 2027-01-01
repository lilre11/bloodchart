// Run it with `node --test server/server.test.mjs`.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { MINUTE, check, keep, level, merge, message, opening, readAlerts, readGone, readKept, share } from "./rules.mjs";
import { newLink, readKeys, removeDevice, start } from "./server.mjs";
import { freePort, served, share as address, startupText } from "./setup.mjs";

const bar = (m, low, high, close, closed) => ({ open_ms: m * MINUTE, high, low, close, closed });
const flat = (price) => ({ a_ms: 0, a: price, b_ms: 1, b: price, log: false });
const make = (more) => readAlerts({ alerts: [{ id: 1, symbol: "BTCUSDT", price: 100, above: true, ...more }] })[0];
const closing = (tf, more) => make({ id: 3, price: 0, tf, about: "line", line: flat(100), ...more });

// The cases in pkg/alerts/cases_tests.blood, which the app's own rules are tested with too.
const shared = readFileSync(new URL("../pkg/alerts/cases_tests.blood", import.meta.url), "utf8");
for (const c of JSON.parse(/r#"([^]*?)"#/.exec(shared)[1])) test(`shared case: ${c.name}`, () => {
  const more = { above: c.above, from_ms: c.from * MINUTE };
  const a = c.tf ? closing(c.tf, { ...more, line: flat(c.level) }) : make({ ...more, price: c.level });
  const fires = c.minutes.flatMap((m, i) => (check(a, bar(m.at, m.low, m.high, m.close, m.closed)) ? [i] : []));
  assert.deepEqual([fires, a.fired_ms], [c.fires, c.fired * MINUTE]);
  if (fires.length > 0) assert.equal(a.price, c.level);
});

// The same cases as pkg/alerts/alerts_tests.blood.
test("a high from before the alert was made doesn't count", () => {
  const a = make();
  assert(!check(a, bar(5, 90, 105, 95, false)));
  assert(!check(a, bar(5, 90, 105, 96, true)));
  assert(check(a, bar(6, 94, 100, 95, false)));
  assert.equal(a.fired_ms, 6 * MINUTE);
});
test("the last price counts in the minute the alert was made, and it goes off once", () => {
  const a = make();
  assert(!check(a, bar(5, 90, 95, 95, false)));
  assert(check(a, bar(5, 90, 101, 101, false)));
  assert(!check(a, bar(6, 90, 120, 95, true)));
});
test("a falling alert waits for a low", () => {
  const a = make({ price: 80, above: false, from_ms: 6 * MINUTE });
  assert(!check(a, bar(6, 80.01, 200, 90, true)));
  assert.equal(a.from_ms, 7 * MINUTE);
  assert(check(a, bar(7, 80, 90, 90, true)));
});
test("an unfinished minute is checked again after a break", () => {
  const a = make({ from_ms: 6 * MINUTE });
  assert(!check(a, bar(6, 90, 95, 95, false)));
  assert.equal(a.from_ms, 6 * MINUTE);
  assert(check(a, bar(6, 90, 100.5, 95, true)));
});
test("a candle counts by its close, once its last minute is closed", () => {
  const a = closing("15m");
  for (let m = 15; m < 29; m++) assert(!check(a, bar(m, 90, 120, 110, true)));
  assert(!check(a, bar(29, 90, 120, 101, false)));
  assert(!check(a, bar(29, 90, 120, 100, true)), "the line itself isn't past it");
  assert.deepEqual([a.from_ms, a.held_ms], [30 * MINUTE, 0]);
  for (let m = 30; m < 44; m++) check(a, bar(m, 90, 120, 90, true));
  assert(check(a, bar(44, 90, 120, 100.5, true)));
  assert.deepEqual([a.price, a.fired_ms], [100, 45 * MINUTE]);
});
test("a candle whose last minutes had no trades is finished by the next one, but not after days", () => {
  const a = closing("5m");
  assert(!check(a, bar(7, 90, 100, 101, true)));
  assert(check(a, bar(12, 90, 100, 97, false)));
  assert.equal(a.fired_ms, 10 * MINUTE);
  const b = closing("5m");
  check(b, bar(7, 90, 100, 101, true));
  assert(!check(b, bar(7 + 5 * 1440, 90, 100, 95, true)));
});
test("weeks start on Monday", () => {
  const day = 1440 * MINUTE;
  assert.equal(opening(20_818 * day + 5, 7 * day), 20_815 * day);
});
test("a line goes on past its ends, also on a log scale", () => {
  const line = { a_ms: 0, a: 100, b_ms: 10, b: 200, log: false };
  assert.equal(level(line, 20), 300);
  assert(Math.abs(level({ ...line, log: true }, 20) - 400) < 1e-9);
  assert.equal(level({ ...line, a: -100, log: true }, 20), 500);
  // Where the line is in the middle of the candle decides.
  const a = closing("1m", { line: { a_ms: 0, a: 0, b_ms: MINUTE, b: 10, log: false } });
  assert(!check(a, bar(9, 1, 95, 95, true)));
  assert(check(a, bar(10, 1, 106, 105.5, true)));
  assert.equal(a.price, 105);
});

test("a new list keeps what was already checked and fired here", () => {
  const mine = [make({ from_ms: 9 * MINUTE }), make({ id: 2, fired_ms: 7 }), make({ id: 3 })];
  const { alerts, news } = merge(mine, [make({ from_ms: 4 * MINUTE }), make({ id: 2 }), make({ id: 4 })]);
  assert.deepEqual(alerts.map((a) => [a.id, a.from_ms, a.fired_ms]), [[1, 9 * MINUTE, 0], [2, 0, 7], [4, 0, 0]]);
  assert.equal(news.length, 0);
});
test("an alert the app saw first is still announced, but an old one isn't", () => {
  const { news } = merge([make()], [make({ fired_ms: 7 }), make({ id: 2, fired_ms: 7 })]);
  assert.deepEqual(news.map((a) => a.id), [1]);
});
test("a number used again is a new alert, and a moved line isn't", () => {
  assert.equal(merge([make({ fired_ms: 7 })], [make({ price: 200 })]).alerts[0].fired_ms, 0);
  assert.equal(merge([make({ fired_ms: 7, made_ms: 1 })], [make({ made_ms: 2 })]).alerts[0].fired_ms, 0);
  const [moved] = merge([closing("5m", { from_ms: 9, held_ms: 8, held: 7 })], [closing("5m", { from_ms: 4, line: flat(50) })]).alerts;
  assert.deepEqual([moved.from_ms, moved.held_ms, moved.held, moved.line.a], [9, 8, 7, 50]);
});
test("damaged lists are refused", () => {
  assert.throws(() => readAlerts(null));
  assert.throws(() => readAlerts({ alerts: [null] }));
  for (const bad of [{ symbol: "btc/../x" }, { symbol: "THYAO.IS" }, { price: 0 }, { from_ms: 1.5 }, { tf: "1M", line: flat(1) }, { tf: "constructor", line: flat(1) }, { tf: "5m" }, { tf: "5m", line: { ...flat(1), b_ms: 0 } }]) assert.throws(() => make(bad), JSON.stringify(bad));
  assert.equal(make({ symbol: "SPYUSDT.P" }).symbol, "SPYUSDT.P");
});
const ours = (uid, more) => readAlerts({ alerts: [{ id: 1, symbol: "BTCUSDT", price: 100, above: true, uid, ...more }] }, true)[0];
const empty = { alerts: [], gone: [] };
test("a shared alert stays until a device says that it was deleted, and then it doesn't come back", () => {
  let s = share(empty, [ours("a"), ours("b")], []);
  s = share(s, [ours("c")], []);
  assert.deepEqual(s.alerts.map((a) => a.uid), ["a", "b", "c"]);
  s = share(s, [ours("c")], ["a"]);
  s = share(s, [ours("a"), ours("b")], []);
  assert.deepEqual([s.alerts.map((a) => a.uid), s.gone], [["b", "c"], ["a"]]);
});
test("two devices that saw the same alert go off give one message", () => {
  let s = share(empty, [ours("a")], []);
  s = share(s, [ours("a", { fired_ms: 7 })], []);
  assert.equal(s.news.length, 1);
  s = share(s, [ours("a", { fired_ms: 8 })], []);
  assert.deepEqual([s.news.length, s.alerts[0].fired_ms], [0, 7]);
});
test("only the device with the drawing moves its line, and a deleted one sets nothing off", () => {
  const on = (more) => ours("a", { price: 0, tf: "1m", line: flat(100), ...more });
  let s = share(empty, [on({ mine: true })], []);
  s = share(s, [on({ line: flat(50) })], []);
  assert.equal(s.alerts[0].line.a, 100);
  s = share(s, [on({ mine: true, line: flat(70) })], []);
  assert.equal(s.alerts[0].line.a, 70);
  s = share(s, [on({ mine: true, line: null })], []);
  assert(!check(s.alerts[0], bar(1, 1, 999, 999, true)));
});
test("a shared list needs names, and can have stocks", () => {
  assert.equal(ours("a", { symbol: "BRK-B.US" }).symbol, "BRK-B.US");
  for (const uid of [undefined, "", "a b", "x".repeat(81)]) assert.throws(() => ours(uid));
  assert.throws(() => ours("a", { symbol: "btc/../x.US" }));
  assert.deepEqual(readGone({}), []);
  for (const gone of ["a", [1], ["a b"], Array(1001).fill("a")]) assert.throws(() => readGone({ gone }));
});

test("the log scale of a line is that of the device that made the alert", () => {
  const on = (more) => ours("a", { price: 0, tf: "1m", line: { a_ms: 0, a: 1, b_ms: 9, b: 2, log: false }, ...more });
  let s = share(empty, [on({ mine: true, made: true, on: "pc.1" })], []);
  s = share(s, [on({ line: { a_ms: 0, a: 5, b_ms: 9, b: 2, log: true } })], []);
  assert.deepEqual([s.alerts[0].line, s.alerts[0].on], [{ a_ms: 0, a: 1, b_ms: 9, b: 2, log: false }, "pc.1"]);
  s = share(s, [on({ made: true, line: { a_ms: 0, a: 5, b_ms: 9, b: 2, log: true } })], []);
  assert.deepEqual(s.alerts[0].line, { a_ms: 0, a: 1, b_ms: 9, b: 2, log: true });
  assert.throws(() => on({ on: "a b" }));
});

const nothing = { store: "S", rev: 0, gone: 0, items: new Map() };
const say = (kept, rev, items = {}, store = "S") => keep(kept, readKept({ store, rev, items: Object.entries(items).map(([key, text]) => ({ key, text })) }), "NEW");
const texts = (kept) => Object.fromEntries([...kept.items].map(([k, x]) => [k, x.text]));
test("a change is taken once, and told to those that haven't seen it", () => {
  const a = say(nothing, 0, { x: "1", y: "1" });
  assert.deepEqual(a.answer, { store: "S", rev: 2, more: false, took: ["x", "y"], items: [] });
  const b = say(a.next, 0);
  assert.deepEqual([b.answer.rev, b.answer.items], [2, [{ key: "x", text: "1" }, { key: "y", text: "1" }]]);
  // The same again is nothing new.
  const c = say(a.next, 0, { x: "1" });
  assert.deepEqual([c.next.rev, c.answer.took, c.answer.items.length], [2, ["x"], 1]);
  assert.deepEqual(say(a.next, 2).answer.items, []);
});
test("what another device changed meanwhile isn't written over or deleted, but sent back", () => {
  const a = say(nothing, 0, { x: "1", y: "1" }).next;
  const b = say(a, 2, { x: "2" }).next;
  for (const text of ["3", null]) {
    const c = say(b, 2, { x: text, y: "9" });
    assert.deepEqual([texts(c.next), c.answer.took, c.answer.items], [{ x: "2", y: "9" }, ["y"], [{ key: "x", text: "2" }]]);
  }
  assert.deepEqual(texts(say(b, 3, { x: "3" }).next), { x: "3", y: "1" });
});
test("after something was deleted, the others hear what is left", () => {
  const a = say(nothing, 0, { x: "1", y: "1" }).next;
  const b = say(a, 2, { x: null });
  assert.deepEqual([texts(b.next), b.next.rev, b.answer.keys], [{ y: "1" }, 3, ["y"]]);
  assert.deepEqual(say(b.next, 2).answer.keys, ["y"]);
  assert.equal(say(b.next, 3).answer.keys, undefined);
  // What is gone already stays gone, and an edit of it brings it back.
  assert.equal(say(b.next, 2, { x: null }).next.rev, 3);
  assert.deepEqual(texts(say(b.next, 2, { x: "5" }).next), { y: "1", x: "5" });
});
test("a device from another store, or from before this one lost something, compares everything first", () => {
  const a = say(nothing, 0, { x: "1" }).next;
  const b = say(a, 1, { x: "2", z: "1" }, "other");
  assert.deepEqual([texts(b.next), b.answer.took, b.answer.items, b.answer.store], [{ x: "1" }, [], [{ key: "x", text: "1" }], "S"]);
  const c = say(a, 8, { x: null });
  assert.deepEqual([texts(c.next), c.answer.store, c.answer.items.length], [{ x: "1" }, "NEW", 1]);
});
test("a lot comes in parts, and there is an end to the room", () => {
  const big = "x".repeat(59_000), all = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`k${i}`, big]));
  const a = say(nothing, 0, all).next;
  const got = [];
  for (let rev = 0, more = true; more;) { const { answer } = say(a, rev); got.push(answer.items.map((x) => x.key)); ({ rev, more } = answer); }
  assert.deepEqual(got, [["k0", "k1", "k2"], ["k3", "k4", "k5"], ["k6", "k7"]]);
  let s = nothing, n = 0;
  for (let r; (r = say(s, s.rev, { [`n${n}`]: big })); n++) s = r.next;
  assert.equal(n, 67);
  // Making room is always possible.
  assert.equal(say(s, s.rev, { n0: null }).next.items.size, 66);
  for (const items of [[{ key: "", text: "" }], [{ key: "a" }], [{ key: "a", text: "x".repeat(60_001) }], [null], "a"]) assert.throws(() => readKept({ items }));
  assert.throws(() => readKept({ rev: -1 }));
});

test("messages say what happened, and when they are late", () => {
  const a = make({ symbol: "PEPEUSDT", price: 0.00000813, above: false, fired_ms: 1_798_390_020_000 });
  assert.equal(message(a, a.fired_ms + 1000).title, "PEPEUSDT fell to 0.00000813");
  assert.equal(message(a, a.fired_ms + 10 * MINUTE).message, "Late: this was about 10 minutes ago.");
  assert.equal(message(closing("15m", { price: 64000.5, about: "rectangle", above: false, fired_ms: 5 }), 6).title, "BTCUSDT 15m closed below the rectangle, 64,000.5");
});

/** Stands in for Binance and ntfy. */
async function fake() {
  const f = { history: [], sent: [], conns: new Set(), failPush: 0, paths: [], unknown: new Set() };
  const server = http.createServer(async (req, res) => {
    if (req.method === "POST") {
      let t = "";
      for await (const p of req) t += p;
      // Some servers read the message as plain text without this.
      if (req.headers["content-type"] !== "application/json") { res.writeHead(415); return res.end(); }
      if (f.failPush > 0) { f.failPush--; res.writeHead(500); return res.end(); }
      f.sent.push(JSON.parse(t));
      return res.end("{}");
    }
    const u = new URL(req.url, "http://x");
    f.paths.push(req.url);
    if (f.unknown.has(u.searchParams.get("symbol"))) { res.writeHead(400); return res.end("{}"); }
    const from = +(u.searchParams.get("startTime") ?? 0);
    const rows = f.history.filter((r) => r[0] >= from).slice(0, +u.searchParams.get("limit"));
    res.end(JSON.stringify(rows));
  });
  server.on("upgrade", (req, sock) => {
    f.paths.push(req.url);
    const accept = createHash("sha1").update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    sock.on("error", () => {});
    sock.on("close", () => f.conns.delete(sock));
    f.conns.add(sock);
  });
  f.live = (symbol, m, low, high, close, closed = false) => {
    const t = Buffer.from(JSON.stringify({ data: { e: "kline", s: symbol, k: { t: m, s: symbol, o: `${close}`, h: `${high}`, l: `${low}`, c: `${close}`, x: closed } } }));
    const head = t.length < 126 ? Buffer.from([0x81, t.length]) : Buffer.from([0x81, 126, t.length >> 8, t.length & 255]);
    for (const c of f.conns) c.write(Buffer.concat([head, t]));
  };
  f.drop = () => { for (const c of f.conns) c.destroy(); };
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  f.base = `127.0.0.1:${server.address().port}`;
  f.close = () => { f.drop(); server.closeAllConnections(); server.close(); };
  return f;
}

const row = (m, low, high, close) => [m, `${close}`, `${high}`, `${low}`, `${close}`, "1"];
async function until(what, why) {
  for (let i = 0; i < 300; i++) { if (await what()) return; await new Promise((r) => setTimeout(r, 20)); }
  assert.fail(`never happened: ${why}`);
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const KEY = "k".repeat(16);

async function rig(t, more = {}) {
  const f = await fake();
  const dir = mkdtempSync(path.join(os.tmpdir(), "alarms-"));
  const where = { rest: `http://${f.base}`, live: `ws://${f.base}` };
  writeFileSync(path.join(dir, "config.json"), JSON.stringify({ key: KEY, topic: "t", port: 0, ntfy: `http://${f.base}`, spot: where, contracts: where, retryMs: 20, staleMs: 400, ...more }));
  let app = await start(dir);
  t.after(async () => { await app.stop(); f.close(); rmSync(dir, { recursive: true, force: true }); });
  const ask = async (method, url, body, key = KEY) => {
    const r = await fetch(`http://127.0.0.1:${app.port}${url}`, { method, headers: { authorization: `Bearer ${key}` }, body: body && JSON.stringify(body) });
    return { code: r.status, open: r.headers.get("access-control-allow-origin"), retry: r.headers.get("retry-after"), ...(r.status === 204 ? {} : await r.json()) };
  };
  return { f, dir, ask, server: app.server, saved: () => JSON.parse(readFileSync(path.join(dir, "state.json"), "utf8")),
    /** Sends a list until the server isn't busy any more, as the app does. */
    async put(alerts, name = "pc") {
      for (;;) { const r = await ask("PUT", `/alerts/${name}`, { alerts }); if (!r.busy) return r; await pause(10); }
    },
    restart: async (between) => { await app.stop(); await between?.(); app = await start(dir); } };
}
const now = () => Math.floor(Date.now() / MINUTE) * MINUTE;

test("only the right key gets in, and a page may ask", async (t) => {
  const { ask } = await rig(t);
  for (const key of ["x".repeat(16), ""]) {
    const no = await ask("PUT", "/alerts/pc", { alerts: [] }, key);
    assert.deepEqual([no.code, no.open], [401, "*"]);
    assert.equal((await ask("POST", "/test", undefined, key)).code, 401);
    assert.equal((await ask("DELETE", "/alerts/pc", undefined, key)).code, 401);
  }
  assert.equal((await ask("OPTIONS", "/alerts/pc", undefined, "")).code, 204);
  assert.equal((await ask("GET", "/", undefined, "")).code, 200);
  assert.equal((await ask("PUT", "/alerts/pc", { alerts: [{}] })).code, 400);
  assert.equal((await ask("PUT", "/alerts/pc", { alerts: [], x: "x".repeat(300_000) }).catch(() => ({ code: 400 }))).code, 400);
  assert.equal((await ask("PUT", "/alerts/../x", { alerts: [] })).code, 404);
});

test("a live price sends one message, even when the first tries fail", async (t) => {
  const { f, put } = await rig(t);
  assert.deepEqual([(await put([make()])).code, (await put([make()])).why], [200, ""]);
  f.failPush = 3;
  f.live("BTCUSDT", now(), 90, 99, 95);
  f.live("BTCUSDT", now(), 90, 101, 101);
  f.live("BTCUSDT", now(), 90, 102, 102);
  await until(() => f.sent.length > 0, "message");
  await pause(150);
  assert.equal(f.sent.length, 1);
  assert.deepEqual([f.sent[0].title, f.sent[0].topic], ["BTCUSDT rose to 100", "t"]);
});

test("two devices with the same numbers don't touch each other", async (t) => {
  const { f, put, ask } = await rig(t);
  await put([make()], "pc");
  await put([make({ symbol: "ETHUSDT", price: 50 })], "phone");
  await put([make({ symbol: "ETHUSDT", price: 50 }), make({ id: 2, symbol: "SOLUSDT" })], "phone");
  f.live("BTCUSDT", now(), 90, 101, 101);
  f.live("ETHUSDT", now(), 90, 101, 101);
  await until(() => f.sent.length === 2, "both messages");
  assert.deepEqual(f.sent.map((x) => x.title), ["BTCUSDT rose to 100", "ETHUSDT rose to 50"]);
  assert.equal((await ask("DELETE", "/alerts/phone")).code, 200);
  await put([make({ id: 9 })]);
  f.live("SOLUSDT", now(), 90, 101, 101);
  f.live("BTCUSDT", now(), 90, 101, 101);
  await until(() => f.sent.length === 3, "the one left");
  assert.equal(f.sent[2].title, "BTCUSDT rose to 100");
});

test("there is room for ten devices", async (t) => {
  const { put } = await rig(t);
  for (let i = 0; i < 10; i++) assert.equal((await put([make()], `d${i}`)).code, 200);
  assert.equal((await put([make()], "d10")).code, 409);
  assert.equal((await put([], "d3")).code, 200);
  assert.equal((await put([make()], "d10")).code, 200);
});

test("a price reached while the connection was down is found afterwards", async (t) => {
  const { f, put } = await rig(t);
  const m = now() - 30 * MINUTE;
  f.history = [row(m, 90, 95, 95)];
  assert.equal((await put([make({ from_ms: m })])).why, "");
  f.history = [row(m, 90, 95, 95), row(m + MINUTE, 90, 150, 95), row(m + 2 * MINUTE, 90, 95, 95)];
  f.drop();
  await until(() => f.sent.length === 1, "late message");
  assert.match(f.sent[0].message, /^Late/);
});

test("a candle that closed past a sloping line is found afterwards", async (t) => {
  const { f, put } = await rig(t);
  const m = opening(now(), 5 * MINUTE) - 30 * MINUTE;
  // The line rises by 1 a minute from 100, and is at 107.5 in the middle of the second candle.
  f.history = Array.from({ length: 12 }, (_, i) => row(m + i * MINUTE, 90, 200, i === 4 ? 102 : i === 9 ? 108 : 150));
  await put([closing("5m", { from_ms: m, line: { a_ms: m, a: 100, b_ms: m + 10 * MINUTE, b: 110, log: false } })]);
  await until(() => f.sent.length === 1, "message");
  assert.equal(f.sent[0].title, "BTCUSDT 5m closed above the line, 107.5");
});

test("missed minutes are looked at two weeks back at most", async (t) => {
  const { f, put } = await rig(t);
  await put([make({ from_ms: 1 })]);
  const from = +/startTime=(\d+)/.exec(f.paths.find((p) => p.includes("startTime")))[1];
  assert(Math.abs(Date.now() - from - 20_000 * MINUTE) < MINUTE);
});

test("an alert doesn't count prices from before it was made, but those since", async (t) => {
  const { f, put } = await rig(t);
  const m = now() - 60 * MINUTE;
  f.history = Array.from({ length: 60 }, (_, i) => row(m + i * MINUTE, 90, i === 20 ? 150 : i === 50 ? 130 : 95, 95));
  // The first alert has the pair's old minutes loaded, with the rise to 150.
  await put([make({ price: 500, from_ms: m }), make({ id: 2, price: 140, made_ms: m + 40 * MINUTE + 5 }), make({ id: 3, price: 120, made_ms: m + 40 * MINUTE + 5 })]);
  await until(() => f.sent.length > 0, "message");
  await pause(100);
  assert.deepEqual(f.sent.map((x) => x.title), ["BTCUSDT rose to 120"]);
});

test("a file that can't be written for a while doesn't stop it", async (t) => {
  const { f, dir, put } = await rig(t);
  await put([make()]);
  const block = path.join(dir, "state.json.new");
  mkdirSync(block);
  f.live("BTCUSDT", now(), 90, 101, 101);
  await until(() => f.sent.length === 1, "message");
  rmSync(block, { recursive: true });
  await until(() => JSON.parse(readFileSync(path.join(dir, "state.json"), "utf8")).lists.pc[0].fired_ms > 0, "saved after all");
});

test("a silent connection is replaced", async (t) => {
  const { f, put } = await rig(t);
  await put([make()]);
  await until(() => f.paths.filter((p) => p.includes("stream")).length > 1, "second connection");
});

test("the answer says whether the alerts are covered, and one unknown pair doesn't stop the others", async (t) => {
  const { f, put } = await rig(t);
  f.unknown.add("GONEUSDT");
  assert.match((await put([make(), make({ id: 2, symbol: "GONEUSDT" })])).why, /doesn't know GONEUSDT/);
  assert.equal((await put([make({ symbol: "ETHUSDT" })], "phone")).why, "", "another device's trouble isn't told");
  f.live("BTCUSDT", now(), 90, 101, 101);
  await until(() => f.sent.length === 1, "message");
  assert.equal((await put([])).why, "");
});

test("contracts use their own names", async (t) => {
  const { f, put } = await rig(t);
  await put([make({ symbol: "SPYUSDT.P" })]);
  assert(f.paths.some((p) => p.includes("spyusdt@kline_1m")));
  f.live("SPYUSDT", now(), 90, 101, 101);
  await until(() => f.sent.length === 1, "message");
  assert.equal(f.sent[0].title, "SPYUSDT.P rose to 100");
});

test("alerts and unsent messages survive a restart", async (t) => {
  const { f, saved, put, restart } = await rig(t);
  await put([make(), make({ id: 2, price: 500 })]);
  f.failPush = Infinity;
  f.live("BTCUSDT", now(), 90, 101, 101);
  await until(() => saved().outbox.length === 1, "queued message");
  assert.match((await put([make(), make({ id: 2, price: 500 })])).why, /can't send messages/);
  await restart(() => { f.failPush = 0; });
  await until(() => f.sent.length > 0, "message after the restart");
  await pause(100);
  assert.equal(f.sent.length, 1);
  assert.deepEqual(saved().lists.pc.map((a) => a.fired_ms === 0), [false, true]);
});

test("the first answer comes at once, before Binance is there", async (t) => {
  const { ask } = await rig(t);
  const r = await ask("PUT", "/alerts/pc", { alerts: [make()] });
  assert.deepEqual([r.code, r.why, r.busy], [200, "", true]);
});

test("the same list again doesn't reconnect", async (t) => {
  const { f, put } = await rig(t);
  await put([make()]);
  const n = f.paths.length;
  await put([make({ from_ms: 5 })]);
  await pause(100);
  assert.equal(f.paths.length, n);
});

test("a test message says whether it left", async (t) => {
  const { f, ask } = await rig(t);
  assert.equal((await ask("POST", "/test")).why, "");
  assert.equal(f.sent[0].title, "Blood Charts");
  f.failPush = Infinity;
  assert.match((await ask("POST", "/test")).why, /ntfy answered 500/);
});

test("a test message that fails isn't kept", async (t) => {
  const { f, ask, saved, restart } = await rig(t);
  f.failPush = 1;
  assert.match((await ask("POST", "/test")).why, /ntfy answered 500/);
  assert.deepEqual(saved().outbox, []);
  await restart();
  await pause(100);
  assert.deepEqual([saved().outbox, f.sent], [[], []]);
});

test("a test message that leaves takes stuck ones along", async (t) => {
  const { f, ask, put, saved } = await rig(t, { retryMs: 60_000 });
  await put([make()]);
  f.failPush = 1;
  f.live("BTCUSDT", now(), 90, 101, 101);
  await until(() => f.failPush === 0, "failed try");
  await pause(100);
  assert.equal(saved().outbox.length, 1);
  assert.equal((await ask("POST", "/test")).why, "");
  await until(() => f.sent.length === 2, "stuck message");
  assert.deepEqual(f.sent.map((x) => x.title), ["Blood Charts", "BTCUSDT rose to 100"]);
});

test("the app isn't told to wait for an alert that already went off here", async (t) => {
  const { f, ask, put } = await rig(t);
  await put([make()]);
  f.live("BTCUSDT", now(), 90, 101, 101);
  await until(() => f.sent.length === 1, "message");
  // With nothing left to watch, the feed doesn't connect again.
  f.drop();
  await pause(150);
  assert.equal(f.conns.size, 0);
  const r = await ask("PUT", "/alerts/pc", { alerts: [make()] });
  assert.deepEqual([r.code, r.why, r.busy], [200, "", undefined]);
});

test("a device may have the name of something every object has", async (t) => {
  const { ask, put, saved } = await rig(t);
  assert.deepEqual([(await put([], "constructor")).code, (await put([make()], "constructor")).why], [200, ""]);
  assert.deepEqual(Object.keys(saved().lists), ["constructor"]);
  assert.equal((await ask("DELETE", "/alerts/constructor")).code, 200);
  assert.deepEqual(Object.keys(saved().lists), []);
});

test("a new alert only reconnects the feed it is on", async (t) => {
  const { f, put } = await rig(t, { staleMs: 10_000 });
  const spot = make(), contract = make({ id: 2, symbol: "SPYUSDT.P" });
  // How often each of them connected.
  const count = () => {
    const all = f.paths.filter((p) => p.includes("/stream"));
    const contracts = all.filter((p) => p.includes("spyusdt")).length;
    return [all.length - contracts, contracts];
  };
  await put([spot, contract]);
  assert.deepEqual(count(), [1, 1]);
  await put([{ ...spot, price: 200 }, contract]);
  assert.deepEqual(count(), [2, 1]);
  await put([{ ...spot, price: 200 }, { ...contract, price: 200 }]);
  assert.deepEqual(count(), [2, 2]);
});

test("it listens where it is told to, and doesn't wait forever for a request", async (t) => {
  const { server } = await rig(t, { host: "127.0.0.1" });
  assert.equal(server.address().address, "127.0.0.1");
  assert.equal(server.requestTimeout, 30_000);
  assert.match((await rig(t)).server.address().address, /^(::|0\.0\.0\.0)$/);
});

test("guessing keys is slowed down, but the right key always gets in", async (t) => {
  const { ask } = await rig(t);
  const guess = () => ask("PUT", "/alerts/pc", { alerts: [] }, "x".repeat(16));
  for (let i = 0; i < 20; i++) assert.equal((await guess()).code, 401);
  const no = await guess();
  assert.deepEqual([no.code, no.error, no.open], [429, "too many tries", "*"]);
  assert(+no.retry > 0 && +no.retry <= 60);
  assert.equal((await ask("PUT", "/alerts/pc", { alerts: [] })).code, 200);
  assert.equal((await guess()).code, 429);
});

test("the first run makes up a topic and a link and is closed to others, and a weak key is refused", async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "alarms-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "config.json");
  writeFileSync(file, JSON.stringify({ key: "short", topic: "t", port: 0 }));
  await assert.rejects(start(dir), /"key"/);
  rmSync(file);
  const lines = [];
  const shown = t.mock.method(console, "log", (...x) => lines.push(x.join(" ")));
  // The usual port may be taken here, and then it still has its settings.
  const ran = await start(dir).then(async (app) => { await app.stop(); return true; }, () => false);
  shown.mock.restore();
  const made = JSON.parse(readFileSync(file, "utf8"));
  assert.deepEqual([made.key, made.host, made.private], [undefined, "127.0.0.1", true]);
  if (ran) assert.match(lines.join(), /https:\/\/ADDRESS\/#[0-9a-f]{48}/);
  assert.match(made.topic, /^charts-[0-9a-f]{24}$/);
});

/** Connects a device with a new link. */
async function join(ask, dir, name) {
  const r = await ask("POST", "/join", { name }, newLink(dir));
  assert.equal(r.code, 200);
  return r.key;
}
/** Two devices on one server, which send what they have as the app does. */
function sharer(ask, dir) {
  const keys = {};
  return async (name, alerts, gone = []) => {
    keys[name] ??= await join(ask, dir, name);
    for (;;) { const r = await ask("PUT", `/shared/${name}`, { alerts, gone }, keys[name]); if (!r.busy) return Object.assign(r, { key: keys[name] }); await pause(10); }
  };
}

test("devices have the same alerts, and one price gives one message", async (t) => {
  const { f, dir, ask, restart } = await rig(t);
  const put = sharer(ask, dir);
  await put("pc", [ours("a")]);
  const got = await put("phone", [ours("b", { symbol: "ETHUSDT", price: 50 })]);
  assert.deepEqual([got.code, got.why, got.alerts.map((a) => a.uid), got.gone], [200, "", ["a", "b"], []]);
  await put("phone", got.alerts);
  f.live("BTCUSDT", now(), 90, 101, 101);
  await until(() => f.sent.length > 0, "message");
  await pause(100);
  assert.equal(f.sent.length, 1);
  await restart();
  const then = await put("pc", [ours("a")]);
  assert.deepEqual(then.alerts.map((a) => a.fired_ms > 0), [true, false]);
  await put("pc", [], ["a"]);
  const last = await put("phone", got.alerts);
  assert.deepEqual([last.alerts.map((a) => a.uid), last.gone], [["b"], ["a"]]);
});

test("devices have the same drawings and lists, also after a restart, and until the last one leaves", async (t) => {
  const { dir, ask, restart } = await rig(t);
  const put = sharer(ask, dir);
  const first = await put("pc", []), phone = (await put("phone", [])).key;
  const [store] = first.kept.split(".");
  const send = (name, key, body) => ask("PUT", `/kept/${name}`, body, key);
  assert.equal((await send("pc", first.key, { store, rev: 0, items: [{ key: "__proto__", text: "1" }] })).rev, 1);
  await restart();
  assert.equal((await put("phone", [])).kept, `${store}.1`);
  const got = await send("phone", phone, { store: "", rev: 0, items: [] });
  assert.deepEqual([got.store, got.items], [store, [{ key: "__proto__", text: "1" }]]);
  assert.equal((await send("phone", phone, { items: [{}] })).code, 400);
  assert.equal((await send("pc", phone, {})).code, 404);
  assert.equal((await send("phone", KEY, {})).code, 404);
  await ask("DELETE", "/alerts/pc", undefined, first.key);
  assert.equal((await send("phone", phone, { store: "", rev: 0 })).items.length, 1);
  await ask("DELETE", "/alerts/phone", undefined, phone);
  assert.deepEqual(JSON.parse(readFileSync(path.join(dir, "kept.json"), "utf8")).items, []);
});

test("stocks are shared but not watched", async (t) => {
  const { f, dir, ask } = await rig(t);
  const r = await sharer(ask, dir)("pc", [ours("a", { symbol: "THYAO.IS" })]);
  assert.deepEqual([r.why, r.alerts[0].from_ms, f.paths], ["", 0, []]);
});

test("a device that leaves doesn't take the shared alerts along, but the last one does", async (t) => {
  const { dir, ask, saved } = await rig(t);
  const put = sharer(ask, dir);
  const { key } = await put("pc", [ours("a")]);
  const phone = (await put("phone", [])).key;
  await ask("DELETE", "/alerts/pc", undefined, key);
  assert.equal((await ask("PUT", "/shared/pc", { alerts: [] }, key)).code, 401);
  assert.equal((await put("phone", [])).alerts.length, 1);
  await ask("DELETE", "/alerts/phone", undefined, phone);
  assert.deepEqual([saved().shared.alerts, saved().heard], [[], {}]);
});

test("the shared list has its limits", async (t) => {
  const { dir, ask } = await rig(t);
  const many = (p) => Array.from({ length: 150 }, (_, i) => ours(`${p}${i}`));
  const pc = await join(ask, dir, "pc"), phone = await join(ask, dir, "phone");
  assert.equal((await ask("PUT", "/shared/pc", { alerts: many("a") }, pc)).code, 200);
  assert.equal((await ask("PUT", "/shared/phone", { alerts: many("b") }, phone)).code, 409);
  assert.equal((await ask("PUT", "/shared/pc", { alerts: [make()] }, pc)).code, 400);
});

test("a link works once, for an hour, and only for connecting", async (t) => {
  const { dir, ask } = await rig(t);
  const code = newLink(dir);
  assert.equal((await ask("PUT", "/shared/pc", { alerts: [] }, code)).code, 401);
  assert.equal((await ask("POST", "/test", undefined, code)).code, 401);
  assert.equal((await ask("POST", "/join", { name: "../x" }, code)).code, 400);
  // Two that ask at the same moment.
  const both = await Promise.all(["pc", "thief"].map((name) => ask("POST", "/join", { name }, code)));
  assert.deepEqual(both.map((r) => r.code).sort(), [200, 401]);
  assert.equal((await ask("POST", "/join", { name: "late" }, code)).code, 401);
  assert.equal((await ask("POST", "/join", { name: "old" }, newLink(dir, Date.now() - 61 * MINUTE))).code, 401);
  // A new link ends the one before.
  const first = newLink(dir);
  newLink(dir);
  assert.equal((await ask("POST", "/join", { name: "x" }, first)).code, 401);
});

test("a device only gets at itself, and can be removed without the others", async (t) => {
  const { dir, ask } = await rig(t);
  const put = sharer(ask, dir);
  const pc = (await put("pc", [ours("a")])).key, phone = (await put("phone", [])).key;
  assert.notEqual(pc, phone);
  assert.equal((await ask("PUT", "/shared/phone", { alerts: [] }, pc)).code, 404);
  assert.equal((await ask("DELETE", "/alerts/phone", undefined, pc)).code, 404);
  assert.equal((await ask("POST", "/join", { name: "x" }, pc)).code, 404);
  assert(removeDevice(dir, "phone") && !removeDevice(dir, "phone") && !removeDevice(dir, "constructor"));
  assert.equal((await ask("PUT", "/shared/phone", { alerts: [] }, phone)).code, 401);
  assert.equal((await put("pc", [])).alerts.length, 1);
});

test("the files on the server let nobody in", async (t) => {
  const { dir, ask, restart } = await rig(t);
  const code = newLink(dir);
  const text = () => ["state.json", "devices.json"].map((f) => readFileSync(path.join(dir, f), "utf8")).join();
  assert(!text().includes(code));
  const { key } = await ask("POST", "/join", { name: "pc" }, code);
  const { hash } = JSON.parse(readFileSync(path.join(dir, "devices.json"), "utf8")).devices.pc;
  assert(!text().includes(key));
  assert.equal((await ask("PUT", "/shared/pc", { alerts: [] }, hash)).code, 401);
  await restart();
  assert.equal((await ask("PUT", "/shared/pc", { alerts: [] }, key)).code, 200);
});

test("the one key of older servers can't see or change what is shared", async (t) => {
  const { dir, ask } = await rig(t);
  const put = sharer(ask, dir);
  await put("pc", [ours("a")]);
  for (const [method, url] of [["PUT", "/shared/pc"], ["PUT", "/shared/new"], ["POST", "/join"]]) {
    const r = await ask(method, url, { alerts: [], name: "x" });
    assert.deepEqual([r.code, r.alerts], [404, undefined]);
  }
  await ask("DELETE", "/alerts/pc");
  assert.equal((await put("pc", [])).alerts.length, 1);
});

test("a private message doesn't say which alert it was", async (t) => {
  const { f, put } = await rig(t, { private: true });
  await put([make()]);
  f.live("BTCUSDT", now(), 90, 101, 101);
  await until(() => f.sent.length === 1, "message");
  assert.deepEqual([f.sent[0].title, f.sent[0].message], ["An alert went off", "Open Blood Charts to see which one."]);
  assert(!/BTC|100/.test(JSON.stringify(f.sent[0])));
});

test("lists that came with the old key go when that is taken away", async (t) => {
  const { dir, put, saved, restart } = await rig(t);
  await put([make()]);
  await restart(() => {
    const { key, ...rest } = JSON.parse(readFileSync(path.join(dir, "config.json"), "utf8"));
    writeFileSync(path.join(dir, "config.json"), JSON.stringify(rest));
  });
  assert.deepEqual(saved().lists, {});
});

test("a PC that was connected here can add a phone, but a phone can't add anything", async (t) => {
  const { dir, ask } = await rig(t, { address: "https://pc.example.ts.net" });
  const pc = await join(ask, dir, "pc-1");
  const got = await ask("POST", "/invite", undefined, pc);
  assert.deepEqual([got.code, got.address, got.page, got.devices], [200, "https://pc.example.ts.net", "https://bloodcharts.github.io/", 1]);
  const phone = await ask("POST", "/join", { name: "phone-1" }, got.key);
  assert.equal(phone.code, 200);
  assert.match(phone.messages, /^http:\/\/127\.0\.0\.1:\d+\/t$/);
  assert.equal((await ask("PUT", "/shared/phone-1", { alerts: [] }, phone.key)).devices, 2);
  assert.equal((await ask("POST", "/join", { name: "phone-2" }, got.key)).code, 401);
  assert.equal((await ask("POST", "/invite", undefined, phone.key)).code, 403);
  assert.equal((await ask("POST", "/invite")).code, 404, "the one key of older servers");
  assert.equal((await ask("POST", "/invite", undefined, "0".repeat(64))).code, 401);
  // Not by calling itself a PC either.
  const other = await ask("POST", "/join", { name: "pc-2" }, (await ask("POST", "/invite", undefined, pc)).key);
  assert.equal((await ask("POST", "/invite", undefined, other.key)).code, 403);
});

test("the link of a device that is removed goes with it", async (t) => {
  const { dir, ask } = await rig(t);
  const pc = await join(ask, dir, "pc-1");
  const { key } = await ask("POST", "/invite", undefined, pc);
  removeDevice(dir, "pc-1");
  assert.equal(readKeys(dir).link, null);
  assert.equal((await ask("POST", "/join", { name: "phone-1" }, key)).code, 401);
});

test("no more phones than there is room for", async (t) => {
  const { dir, ask } = await rig(t);
  const pc = await join(ask, dir, "pc-1");
  for (let i = 0; i < 9; i++) await join(ask, dir, `phone-${i}`);
  assert.equal((await ask("POST", "/invite", undefined, pc)).code, 409);
});

/** Tailscale's command with these settings. It answers as the real one does. */
function tail(config, { state = "Running", asks = false } = {}) {
  const calls = [];
  return { calls, call: async (args, hear) => {
    calls.push(args.join(" "));
    if (args[0] === "status") return { code: 0, out: JSON.stringify({ BackendState: state }) };
    if (args[1] === "status") return { code: 0, out: JSON.stringify(config) };
    if (asks) { hear("Serve is not enabled on your tailnet.\nTo enable, visit:\n"); hear("To enable, visit:\n\n  https://login.tailscale.com/f/serve?node=x\n"); hear("https://login.tailscale.com/f/serve?node=x\n."); }
    const port = /^--https=(\d+)$/.exec(args[2])[1];
    (config.TCP ??= {})[port] = { HTTPS: true };
    (config.Web ??= {})[`pc.x.ts.net:${port}`] = { Handlers: { "/": { Proxy: `http://127.0.0.1:${args[3]}` } } };
    return { code: 0, out: "" };
  } };
}
const site = (port, to) => ({ TCP: { [port]: { HTTPS: true } }, Web: { [`pc.x.ts.net:${port}`]: { Handlers: { "/": { Proxy: to } } } } });

test("setting up finds an address that is free, and uses the one that is there", async () => {
  const fresh = tail({});
  assert.equal(await address(8787, assert.fail, fresh.call), "https://pc.x.ts.net");
  const calls = fresh.calls.length;
  assert.equal(await address(8787, assert.fail, fresh.call), "https://pc.x.ts.net");
  assert(!fresh.calls.slice(calls).some((c) => c.includes("--bg")), "nothing to do the second time");
  // What the user has there already stays.
  const busy = tail(site(443, "http://127.0.0.1:3000"));
  assert.equal(await address(8787, assert.fail, busy.call), "https://pc.x.ts.net:8443");
  assert.equal(freePort({ TCP: { 443: {}, 8443: {}, 10000: {} } }), undefined);
  assert.equal(served({}, 8787), null);
});

test("setting up says what the user has to do", async () => {
  const said = [];
  assert.equal(await address(8787, (x) => said.push(x), tail({}, { asks: true }).call), "https://pc.x.ts.net");
  assert.equal(said.length, 1);
  assert.match(said[0], /https:\/\/login\.tailscale\.com\/f\/serve\?node=x\n/);
  await assert.rejects(address(8787, assert.fail, tail({}, { state: "NeedsLogin" }).call), /sign in/);
  await assert.rejects(address(8787, assert.fail, async () => ({ code: -1, out: "" })), /isn't installed/);
  const open = { ...site(443, "http://127.0.0.1:8787"), AllowFunnel: { "pc.x.ts.net:443": true } };
  await assert.rejects(address(8787, assert.fail, tail(open).call), /whole internet/);
});

test("what starts it with Windows keeps odd folder names", () => {
  const text = startupText("C:\\100% mine\\setup.mjs", "C:\\data");
  assert(text.includes("100%% mine") && text.includes("--quiet") && text.includes('set "DATA='));
});
