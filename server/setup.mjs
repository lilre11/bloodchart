// Sets the alarm server up in one step and runs it: `node setup.mjs`. It gives the server an https address
// that only your own devices reach, through Tailscale, and connects Blood Charts on this PC. Opened again, it
// only does what is missing.
//   --app FILE ...   opens Blood Charts, connected. What follows goes to it as well.
//   --quiet          only runs the server, as when Windows starts it
//   autostart on     starts it with Windows from now on, and `autostart off` ends that
import { spawn } from "node:child_process";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { configure, newLink, readKeys, settings, start } from "./server.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
/** The ports that Tailscale's https address may have here. The first is part of every https address. */
const PORTS = [443, 8443, 10000];

/** Runs a program to its end. `hear` gets what it says meanwhile. */
function run(file, args, hear = () => {}) {
  return new Promise((resolve) => {
    let out = "";
    const p = spawn(file, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const add = (x) => { out += x; hear(out); };
    p.stdout.on("data", add);
    p.stderr.on("data", add);
    p.on("error", () => resolve({ code: -1, out }));
    p.on("close", (code) => resolve({ code, out }));
  });
}

/** Where Tailscale is. An open terminal may not know it yet after it was installed. */
function tailscale() {
  const places = { win32: path.join(process.env.ProgramFiles ?? "C:\\Program Files", "Tailscale", "tailscale.exe"), darwin: "/Applications/Tailscale.app/Contents/MacOS/Tailscale" };
  const place = places[process.platform];
  return place && existsSync(place) ? place : "tailscale";
}

/** The address in Tailscale's settings that leads to `port` here, and whether the whole internet reaches it. */
export function served(config, port) {
  for (const [host, site] of Object.entries(config?.Web ?? {})) {
    if (![`http://127.0.0.1:${port}`, `http://localhost:${port}`].includes(site.Handlers?.["/"]?.Proxy)) continue;
    return { address: `https://${host.replace(/:443$/, "")}`, open: Boolean(config.AllowFunnel?.[host]) };
  }
  return null;
}
/** A port for the address that nothing else has. */
export const freePort = (config) => PORTS.find((p) => !config?.TCP?.[p]);

/**
 * Gives `port` of this computer an https address in the user's own Tailscale network. Fails with what to do.
 * `call` runs Tailscale's command.
 */
export async function share(port, say = console.log, call = (args, hear) => run(tailscale(), args, hear)) {
  const json = async (...args) => { const r = await call(args); try { return JSON.parse(r.out); } catch { return r.code === -1 ? null : {}; } };
  const state = await json("status", "--json");
  if (!state) throw new Error("Tailscale isn't installed. Get it at https://tailscale.com/download");
  if (state.BackendState !== "Running") throw new Error("Tailscale isn't connected. Open it and sign in");
  const look = async () => served(await json("serve", "status", "--json"), port);
  let found = await look();
  if (!found) {
    const to = freePort(await json("serve", "status", "--json"));
    if (!to) throw new Error(`Tailscale already uses the ports ${PORTS.join(", ")} for something else`);
    let told = false;
    // The first time it waits until the user allows it on a page of theirs.
    const r = await call(["serve", "--bg", `--https=${to}`, `${port}`], (out) => {
      const page = /https:\/\/login\.tailscale\.com\/\S+/.exec(out)?.[0];
      if (!page || told) return;
      told = true;
      say(`\nTailscale has to allow private addresses once. Open this page, allow it with HTTPS, and come back:\n   ${page}\nThis makes the computer's name in Tailscale public, but only your own devices can open the address. Leave Funnel off.\n`);
    });
    found = await look();
    if (!found) throw new Error(`Tailscale says: ${r.out.trim() || `error ${r.code}`}`);
  }
  if (found.open) throw new Error(`${found.address} is open to the whole internet. End that with "tailscale funnel reset"`);
  return found.address;
}

/** The file that starts the server with Windows, and what is in it. */
const startup = () => path.join(process.env.APPDATA ?? "", "Microsoft", "Windows", "Start Menu", "Programs", "Startup", "Blood Charts alarm server.cmd");
export function startupText(script, data) {
  const safe = (x) => x.replaceAll("%", "%%");
  return ["@echo off", "chcp 65001 >nul", ...(data ? [`set "DATA=${safe(path.resolve(data))}"`] : []), `start "Blood Charts alarm server" /min "${safe(process.execPath)}" "${safe(path.resolve(script))}" --quiet`, ""].join("\r\n");
}
export function autostart(on, script = process.argv[1]) {
  if (on) writeFileSync(startup(), startupText(script, process.env.DATA)); else rmSync(startup(), { force: true });
}

/** Whether the alarm server already runs on this port. */
async function runs(port) {
  try { return (await (await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(3000) })).json()).name === "Blood Charts alarm server"; } catch { return false; }
}

/** Does all of it. `args` are those of the command. */
export async function setup(dir, args) {
  if (args[0] === "autostart") {
    if (process.platform !== "win32" || !["on", "off"].includes(args[1])) { process.exitCode = 1; return console.log("Use it on Windows, as: node setup.mjs autostart on, or off"); }
    autostart(args[1] === "on");
    configure(dir, { autostart: args[1] === "on" });
    return console.log(args[1] === "on" ? "The alarm server starts with Windows from now on." : "The alarm server doesn't start with Windows any more.");
  }
  const quiet = args.includes("--quiet");
  const { cfg } = settings(dir);
  let app = null;
  try { app = await start(dir); } catch (e) {
    if (e.code !== "EADDRINUSE" || !(await runs(cfg.port))) throw e;
    if (quiet) return;
    console.log("The alarm server already runs in another window.");
  }
  if (app) for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => {
    setTimeout(() => process.exit(0), 5000);
    app.stop().finally(() => process.exit(0));
  });
  if (quiet) return;

  // An address that the user wrote there, such as of their own domain, stays.
  let address = cfg.address;
  if (!address || /^https:\/\/[^/]*\.ts\.net(:\d+)?$/.test(address)) {
    try {
      address = await share(cfg.port);
      if (address !== cfg.address) configure(dir, { address });
    } catch (e) { address = ""; console.log(`\nPhones can't connect yet. ${e.message}.\nThen open this again.\n`); }
  }
  if (address) console.log(`Your devices reach it at ${address}, and nobody else does.`);

  const at = args.indexOf("--app");
  // A PC that can add phones is all that is needed. Every other device comes through that.
  const link = Object.values(readKeys(dir).devices).some((d) => d.adds) ? "" : `http://127.0.0.1:${cfg.port}/#${newLink(dir)}`;
  if (at >= 0 && args[at + 1]) {
    const p = spawn(args[at + 1], [...args.slice(at + 2), ...(link ? ["--connect", link] : [])], { detached: true, stdio: "ignore" });
    p.on("error", (e) => console.log(`Blood Charts can't be opened: ${e.message}`));
    p.unref();
  } else if (link) console.log(`\nIn Blood Charts on this PC, open "Alarm server" under the alerts and connect with this link, within an hour:\n   ${link}\n${address ? `In a browser or on another PC the link is ${address}/${link.slice(link.indexOf("#"))}\n` : ""}`);
  if (address) console.log('To add a phone, choose "Add a phone" in Blood Charts under "Alarm server".');

  if (app && process.platform === "win32" && process.stdin.isTTY && settings(dir).cfg.autostart === undefined) {
    const ask = createInterface({ input: process.stdin, output: process.stdout });
    const said = (await ask.question("\nStart the alarm server with Windows from now on? It gets a small window of its own. (y/n) ")).trim().toLowerCase();
    ask.close();
    try {
      if (said.startsWith("y")) autostart(true);
      configure(dir, { autostart: said.startsWith("y") });
      console.log(said.startsWith("y") ? "It will." : "It won't.");
    } catch (e) { console.log(`That didn't work: ${e.message}`); }
  }
  if (app) console.log("\nAlerts are watched while this window is open and the computer is awake.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await setup(process.env.DATA || path.join(here, "data"), process.argv.slice(2));
