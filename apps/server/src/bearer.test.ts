// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts"; const B = { WSL: "", start: async (...a) => { const x = await D.launch(...a); x.url = x.state().origin; return x; } };
const L = K.LABEL;
const tree = (pid) => { const rows = D.sh("ps", ["-axo", "pid=,ppid="]).trim().split("\n").map((l) => l.trim().split(/\s+/).map(Number)); const mine = new Set([pid]); for (let grew = true; grew; ) { grew = false; for (const [a, b] of rows) if (mine.has(b) && !mine.has(a)) { mine.add(a); grew = true; } } return [...mine]; };
const sudo = (...a) => { const r = CP.spawnSync("sudo", ["-n", ...a], { encoding: "utf8" }); return `${r.status} ${(r.stdout + r.stderr).trim().slice(0, 160)}`; };
const setClock = (ms) => { const d = new Date(ms), p = (n) => String(n).padStart(2, "0"); return sudo("date", `${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${d.getFullYear()}.${p(d.getSeconds())}`); };
it("the desktop session after 31 days on macOS", async () => {
  D.os(); if (!process.env.E2E_BUILT) D.build(L); const dist = P.join(D.desktop, "dist-electron"); const src = FS.readFileSync(P.join(dist, "main.cjs"), "utf8"), parts = src.split(/desktopBootstrapSecret: input\.bootstrapSecret/); out(`${L} secret lines in the built main process ${parts.length - 1}`);
  FS.writeFileSync(P.join(dist, "main-fixed.cjs"), parts.join("...{}"));
  const apps = [];
  const open = async (kind, main) => { const root = K.tmp(kind), proj = K.repo(P.join(root, "acme")); let a = await B.start(root, { providerInstances: D.acp() }, { E2E_MAIN: main }); a.kind = kind; a.proj = proj; apps.push(a); await a.onboarded(); if (B.WSL) out(`wsl project ${B.wsl("sh", "-c", `mkdir -p /root/acme && cd /root/acme && git init -q -b main . ; ${process.env.E2E_WSL_NODE ?? "node"} ${B.winPath(P.join(D.server, "dist/bin.mjs"))} project add /root/acme`).slice(-300)}`); else a.thread = (K.must(a.home, ["project", "add", proj]), await K.start(a.home, proj, "hello", "e2e", "reply-1", "--title", "Before the wait")); await sleep(2000); const keep = { kind, proj, thread: a.thread }; apps.pop(); await a.close(); await sleep(2500); a = Object.assign(await B.start(root, { providerInstances: D.acp() }, { E2E_MAIN: main }), keep); apps.push(a); await sleep(2500); return a; };
  const read = async (a, n = 1) => a.page.evaluate((n) => Promise.all(Array.from({ length: n }, () => window.desktopBridge.getLocalEnvironmentBearerToken().catch((e) => `ERROR ${e.message}`))), n);
  const state = async (a, t) => { const h = { headers: { authorization: `Bearer ${t}` } }; const s = await fetch(`${a.url}/api/auth/session`, h), l = await fetch(`${a.url}/api/connect/link-state`, h); return `link-state ${l.status}, authenticated ${(await s.json()).authenticated}`; };
  const screen = async (a) => (await K.text(a.page)).replace(/\n+/g, " / ").slice(0, 330);
  const turn = async (a) => { if (a.thread) await a.go(`#/${a.environmentId}/${a.thread}`); else await a.go("#/"); await sleep(3000); const before = (await K.text(a.page)).split("Step 1 of 1").length; await K.say(a.page, "after the wait"); await sleep(7000); const t = await K.text(a.page); out(`${L} ${a.kind} turn: sent shown ${t.includes("after the wait")}, new answers ${t.split("Step 1 of 1").length - before}`); };
  for (const [k, m] of [...(process.env.E2E_FIXED_ONLY || FS.existsSync(P.join(import.meta.dirname, "e2eFixed.txt")) ? [] : [["rotating", "dist-electron/main.cjs"]]), ...(B.WSL ? [] : [["fixed", "dist-electron/main-fixed.cjs"]])]) try { await open(k, m); } catch (e) { out(`${L} STOPPED open ${k} ${String(e.stack ?? e).slice(0, 900)}`); }
  let moved = false; const real0 = Date.now(), mono0 = performance.now();
  try {
    for (const a of apps) { const [x, y] = await read(a, 2); a.old = x; out(`${L} ${a.kind} day 0: same token on two reads ${x === y}, ${await state(a, x)}`); await K.shot(a.page, `${a.kind}-day0`); }
    const pids = apps.flatMap((a) => tree(a.app.process().pid)); out(`${L} processes to freeze ${pids.length}`);
    out(`${L} network time ${sudo("systemsetup", "-setusingnetworktime", "off")} timed ${sudo("killall", "-STOP", "timed")}`);
    const sig = (n) => pids.filter((p) => { try { process.kill(p, n); return true; } catch { return false; } }).length; const stopped = sig("SIGSTOP"); await sleep(2000); moved = true; const c = setClock(Date.now() + 31 * 86_400_000); await sleep(1000); sig("SIGCONT"); out(`${L} frozen ${stopped}, clock ${c}, now ${new Date().toISOString().slice(0, 16)}`); moved = true; await sleep(3000); for (const a of apps) { const [x] = await read(a); out(`${L} ${a.kind} 3 s after the jump: new token ${x !== a.old}, app clock ${await a.page.evaluate(() => new Date().toISOString().slice(0, 10))}, main process clock ${await a.app.evaluate(() => new Date().toISOString().slice(0, 10))}`); } await sleep(65_000);
    if (B.WSL) out(`wsl clock ${B.wsl("date").trim()}`);
    for (const a of apps) { const [x, y] = await read(a, 2); out(`${L} ${a.kind} main process clock ${await a.app.evaluate(() => new Date().toISOString().slice(0, 10))}`); out(`${L} ${a.kind} day 31: new token ${x !== a.old}, two reads at once equal ${x === y}, ${/^ERROR/.test(x) ? x.slice(0, 200) : await state(a, x)}; old token ${await state(a, a.old)}`); }
    await Promise.all(apps.map((a) => a.page.reload())); await sleep(11_000);
    for (const a of apps) { out(`${L} ${a.kind} after reload [${await screen(a)}]`); await K.shot(a.page, `${a.kind}-reload`); }
    if (L.includes("head") || B.WSL) for (const a of apps) { await K.part(a.page, `${a.kind}-turn`, () => turn(a)); await K.shot(a.page, `${a.kind}-turn`); }
  } catch (e) { out(`${L} STOPPED ${String(e.stack ?? e).slice(0, 1200)}`); }
  finally { if (moved) out(`${L} clock back ${setClock(real0 + performance.now() - mono0)} timed ${sudo("killall", "-CONT", "timed")} ${sudo("systemsetup", "-setusingnetworktime", "on")}`); for (const a of apps) await a.close(); }
}, 1_500_000);
