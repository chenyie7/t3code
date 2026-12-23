// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process";
import * as Crypto from "node:crypto";
import * as FS from "node:fs";
import * as Http from "node:http";
import * as OS from "node:os";
import * as P from "node:path";
import { it } from "vite-plus/test";
import { out, put, sleep } from "./e2eSrv.ts";

const HERE = import.meta.dirname, SERVER = P.resolve(HERE, ".."), REPO = P.resolve(SERVER, "../..");
const LABEL = "com.t3tools.t3code.service", uid = process.getuid(), domain = `gui/${uid}`, target = `${domain}/${LABEL}`;
const HOME = OS.homedir(), PLIST = P.join(HOME, "Library/LaunchAgents", `${LABEL}.plist`);
const OLD = "0.1.16", A = "0.1.17", B = "0.1.18";
const root = FS.realpathSync(FS.mkdtempSync(P.join(HOME, "boot-e2e-")));
const cleanEnv = (x = {}) => { const e = { ...process.env, ...x }; for (const k of Object.keys(e)) if (/^(VITEST|NODE_ENV|NODE_OPTIONS|T3CODE_(PORT|HOST|HOME))/.test(k)) delete e[k]; return e; };
const run = (cmd, args, opt = {}) => new Promise((res) => {
  const t = Date.now(), c = CP.spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"], ...opt }); let text = "";
  c.stdout.on("data", (d) => (text += d)); c.stderr.on("data", (d) => (text += d));
  const timer = setTimeout(() => { text += "\n[killed by the test: too slow]"; c.kill("SIGKILL"); }, opt.ms ?? 60_000);
  c.on("error", (e) => (text += String(e))); c.on("close", (code) => (clearTimeout(timer), res({ code, text, secs: +((Date.now() - t) / 1000).toFixed(1) })));
});
const must = async (cmd, args, opt) => { const r = await run(cmd, args, opt); if (r.code !== 0) throw new Error(`${cmd} ${args.join(" ")} -> ${r.code}: ${r.text.slice(-2500)}`); return r.text; };
const until = async (ms, f) => { const end = Date.now() + ms; for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) return undefined; await sleep(250); } };
const lc = (...a) => run("launchctl", a, { ms: 130_000 });
const loadedCode = async () => (await lc("print", target)).code;
const pid = async () => Number(/\n\s*pid = (\d+)/.exec((await lc("print", target)).text)?.[1]) || undefined;
const png = (name, file) => { const b = FS.readFileSync(file).toString("base64"), n = Math.ceil(b.length / 3000); for (let i = 0; i < n; i++) put(`E2EPNG ${name} ${i} ${n} ${b.slice(i * 3000, (i + 1) * 3000)}\n`); };
const brief = (s) => s.replaceAll(root, "").split("\n").map((l) => l.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").trim()).filter((l) => l && !/^at |^(Downloading|Verifying|Extracting|Checking)/.test(l)).join(" | ").slice(0, 700);
const BOOT = P.join(SERVER, "src/cloud/bootService.ts"), PKG = P.join(SERVER, "package.json");

it("launchd stop and start", async () => {
  const mac = (await run("sw_vers", ["-productVersion"])).text.trim();
  out(`macOS ${mac} build ${(await run("sw_vers", ["-buildVersion"])).text.trim()} ${process.arch} darwin ${OS.release()}`);
  const http = Http.createServer((q, s) => { const f = P.join(root, decodeURIComponent(new URL(q.url, "http://x").pathname)); if (!f.startsWith(root) || !FS.existsSync(f)) return void s.writeHead(404).end(); s.writeHead(200, { "content-length": FS.statSync(f).size }); FS.createReadStream(f).pipe(s); });
  await new Promise((r) => http.listen(0, "127.0.0.1", r)); const web = `http://127.0.0.1:${http.address().port}`;

  // one released 0.1.16 folder; every build is that folder with this commit's executable
  const work = P.join(root, "work"), stem = (v) => `t3-${v}-darwin-arm64`, oldTgz = P.join(work, "old.tgz"); FS.mkdirSync(work);
  await must("curl", ["-fsSL", "--retry", "3", "-o", oldTgz, `https://github.com/pingdotgg/t3code/releases/download/v${OLD}/${stem(OLD)}.tar.gz`], { ms: 240_000 }); await must("tar", ["-xzf", oldTgz, "-C", work], { ms: 120_000 });
  const publish = (variant, v, tgz) => { const d = P.join(root, `rel-${variant}`, `v${v}`); FS.mkdirSync(d, { recursive: true }); const f = P.join(d, `${stem(v)}.tar.gz`); FS.copyFileSync(tgz, f); FS.writeFileSync(P.join(d, "SHA256SUMS"), `${Crypto.createHash("sha256").update(FS.readFileSync(f)).digest("hex")}  ${stem(v)}.tar.gz\n`); };
  const pkg = FS.readFileSync(PKG, "utf8"), exes = {};
  const variants = FS.readFileSync(P.join(HERE, "e2eLabel.txt"), "utf8").trim().split(" "), has = (v) => variants.includes(v);
  for (const variant of variants) {
    FS.copyFileSync(P.join(HERE, `e2eBoot-${variant}.txt`), BOOT); exes[variant] = {}; publish(variant, OLD, oldTgz);
    for (const v of [A, B]) {
      FS.writeFileSync(PKG, pkg.replace(/"version": "[^"]+"/, `"version": "${v}"`)); await must("vp", ["run", "build:exe"], { cwd: SERVER, env: cleanEnv(), ms: 400_000 });
      const w = P.join(work, `${variant}-${v}`); FS.mkdirSync(w); await must("cp", ["-Rc", P.join(work, stem(OLD)), P.join(w, stem(v))]); const exe = P.join(w, stem(v), "t3"); FS.rmSync(exe); FS.copyFileSync(P.join(SERVER, "dist-exe/t3"), exe); FS.chmodSync(exe, 0o755); await must("codesign", ["-f", "-s", "-", exe]);
      const tgz = P.join(w, "x.tgz"); await must("sh", ["-c", `tar -cf - -C "${w}" "${stem(v)}" | gzip -1 > "${tgz}"`], { ms: 180_000 }); publish(variant, v, tgz); exes[variant][v] = exe;
    }
    out(`built ${variant}: ${(await run(exes[variant][A], ["--version"])).text.trim()} and ${(await run(exes[variant][B], ["--version"])).text.trim()}`);
  }
  FS.writeFileSync(PKG, pkg); const oldExe = P.join(work, stem(OLD), "t3");

  let n = 0;
  const wipe = async () => { const p = await pid(); if (p) try { process.kill(p, "SIGCONT"); } catch {} await lc("bootout", target); await until(110_000, async () => (await loadedCode()) !== 0); for (const h of new Set((await lc("print", domain)).text.match(new RegExp(`${LABEL}\\.handoff\\.\\w+`, "g")) ?? [])) await lc("bootout", `${domain}/${h}`); FS.rmSync(PLIST, { force: true }); };
  /** Fresh T3 home with a running service of `from`, then `body`. */
  const scene = async (variant, name, from, body) => {
    const base = P.join(root, `h${++n}`, "t3 home"), mirror = `${web}/rel-${variant}`; FS.mkdirSync(base, { recursive: true });
    FS.writeFileSync(P.join(base, "service.env"), `T3CODE_LAN=false\nT3CODE_TELEMETRY_ENABLED=0\n`);
    const env = { HOME, USER: process.env.USER, SHELL: "/bin/zsh", PATH: "/usr/bin:/bin:/usr/sbin:/sbin", T3CODE_RELEASE_BASE_URL: mirror, T3CODE_TELEMETRY_ENABLED: "0" };
    const t3 = (exe, args) => run(exe, [...args, "--base-dir", base], { ms: 200_000, cwd: P.dirname(base), env });
    const answers = async () => { try { const { origin } = JSON.parse(FS.readFileSync(P.join(base, "userdata/server-runtime.json"), "utf8")); const r = await fetch(`${origin}/.well-known/t3/environment`, { signal: AbortSignal.timeout(1500) }); return r.ok ? { origin, version: (await r.json()).serverVersion } : undefined; } catch { return undefined; } };
    const state = async () => ({ server: (await answers())?.version ?? "none", job: (await loadedCode()) === 0 ? "loaded" : "gone", pid: await pid(), plist: FS.existsSync(PLIST) });
    const log = P.join(base, "userdata/logs/boot-service.log"), bootLog = () => (FS.existsSync(log) ? FS.readFileSync(log, "utf8").match(/Background setup failed[^\n]*|Bootstrap failed[^\n]*|Boot-out failed[^\n]*|Unrecognized target[^\n]*/g) ?? [] : []);
    /** want: version that must answer from a new process. */
    const check = async (label, r, before, want) => { const got = want && (await until(r.code === 0 ? 60_000 : 12_000, async () => { const s = await state(); return s.server === want && s.pid && s.pid !== before.pid && s; })); const after = got || (await state()); out(`CASE ${JSON.stringify({ variant, case: label, exit: r.code, secs: r.secs, before: before.server, after: after.server, newProcess: after.pid !== undefined && after.pid !== before.pid, job: after.job, plist: after.plist, ok: want ? !!got && r.code === 0 : undefined, bootLog: bootLog(), text: brief(r.text) })}`); return after; };
    /** Types the command in a real T3 terminal, a child of the running service. */
    const inside = async (exe, args) => {
      const p = await t3(exe, ["pair"]), token = /#token=([^\s\x1b"]+)/.exec(p.text)?.[1]; if (!token) throw new Error("pair " + brief(p.text));
      const { origin } = await answers(), r = await fetch(`${origin}/api/auth/browser-session`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ credential: decodeURIComponent(token) }) }); if (!r.ok) throw new Error(`session ${r.status} ${await r.text()}`);
      const ws = new WebSocket(`${origin.replace(/^http/, "ws")}/ws?orchestrationProtocol=2`, { headers: { cookie: r.headers.get("set-cookie").split(";")[0] } }); await new Promise((a, b) => { ws.onopen = a; ws.onerror = (e) => b(new Error("ws " + e.message)); });
      let id = 0; const live = new Map(); ws.onmessage = (e) => { const d = JSON.parse(String(e.data)); for (const m of Array.isArray(d) ? d : [d]) if (m._tag === "Exit") live.get(String(m.requestId))?.(m.exit); };
      const call = (tag, payload) => new Promise((a, b) => { const k = String(++id), t = setTimeout(() => b(new Error(`${tag} no answer`)), 20_000); live.set(k, (x) => { clearTimeout(t); x._tag === "Success" ? a(x.value) : b(new Error(JSON.stringify(x).slice(0, 700))); }); ws.send(JSON.stringify({ _tag: "Request", id: k, tag, payload, headers: [] })); });
      const o = { threadId: Crypto.randomUUID(), terminalId: "term-1" }, dir = P.dirname(base), q = (s) => `'${s}'`; const snap = await call("terminal.open", { ...o, cwd: dir, cols: 200, rows: 50 }); await sleep(2500);
      const script = P.join(dir, "inside.sh"); FS.writeFileSync(script, `export T3CODE_RELEASE_BASE_URL=${mirror}\necho "unit=$T3_BOOT_SERVICE_UNIT home=$HOME" > ${q(P.join(dir, "who"))}\n${q(exe)} ${args.join(" ")} --base-dir ${q(base)} > ${q(P.join(dir, "text"))} 2>&1\necho $? > ${q(P.join(dir, "code"))}\n`);
      const t = Date.now(); await call("terminal.write", { ...o, data: `sh ${q(script)}\r` }); const code = await until(100_000, () => { try { return FS.readFileSync(P.join(dir, "code"), "utf8").trim() || undefined; } catch { return undefined; } }); const read = (f) => { try { return FS.readFileSync(P.join(dir, f), "utf8"); } catch { return ""; } };
      try { ws.close(); } catch {} return { code: code === undefined ? null : Number(code), secs: +((Date.now() - t) / 1000).toFixed(1), text: `${read("text")}\n[in T3 terminal pid ${snap?.pid}, ${read("who").trim()}]` };
    };
    try {
      await wipe(); const first = await t3(from, ["service", "install"]), up = await until(60_000, async () => { const s = await state(); return s.server !== "none" && s.pid && s; });
      if (!up) throw new Error(`setup: ${first.code} ${brief(first.text)}`);
      await body({ base, t3, state, check, inside, before: up, log, bootLog, env, mirror });
    } catch (e) { out(`Error [${variant} ${name}] ${String(e?.stack ?? e).slice(0, 1500)}`); }
    finally { await wipe(); }
  };

  // 1. the cause, with no T3 code between
  if (has("main")) await scene("main", "cause", exes.main[A], async ({ state }) => {
    const say = async (what, r) => { const s = await state(); out(`CAUSE ${JSON.stringify({ cmd: what, exit: r.code, secs: r.secs, job: s.job, server: s.server, text: brief(r.text) })}`); };
    const back = async () => { if ((await loadedCode()) !== 0) { await say("bootstrap", await lc("bootstrap", domain, PLIST)); await until(40_000, async () => (await state()).server !== "none"); await sleep(1500); } };
    await say("before", await lc("print-disabled", domain).then((r) => ({ ...r, text: "" }))); await say("bootout --wait", await lc("bootout", "--wait", target)); await say("bootstrap over it", await lc("bootstrap", domain, PLIST)); await until(40_000, async () => (await state()).server !== "none"); await sleep(1500); await back();
    let t = Date.now(); const plain = await lc("bootout", target); const first = await loadedCode(); await until(100_000, async () => (await loadedCode()) !== 0); out(`CAUSE after plain bootout: first print exit ${first}, label gone after ${((Date.now() - t) / 1000).toFixed(1)} s`); await say("bootout (plain)", plain);
    await say("bootout of an unloaded job", await lc("bootout", target)); await say("bootout --wait of an unloaded job", await lc("bootout", "--wait", target)); out(`CAUSE print of an unloaded job exits ${await loadedCode()}`); await back();
    const p = await pid(); process.kill(p, "SIGSTOP"); setTimeout(() => { try { process.kill(p, "SIGCONT"); } catch {} }, 12_000); t = Date.now(); await say("bootout, service frozen 12 s", await lc("bootout", target)); await say("second bootout while it drains", await lc("bootout", target)); await say("bootstrap while it drains", await lc("bootstrap", domain, PLIST)); await until(110_000, async () => (await loadedCode()) !== 0); out(`CAUSE label gone after ${((Date.now() - t) / 1000).toFixed(1)} s`); await say("bootstrap after the label is gone", await lc("bootstrap", domain, PLIST)); await until(30_000, async () => (await state()).server !== "none"); await say("then", { code: 0, secs: 0, text: "" });
  });

  for (const v of variants) {
    const a = exes[v][A], b = exes[v][B];
    if (v !== "fixed") {
      await scene(v, "install over released", oldExe, async (s) => { await s.check("service install over released 0.1.16", await s.t3(a, ["service", "install"]), s.before, A); });
      await scene(v, "update", a, async (s) => { await s.check("t3 update to a newer build", await s.t3(a, ["update", B, "--yes"]), s.before, B); });
      await scene(v, "restart", a, async (s) => { await s.check("t3 service restart", await s.t3(a, ["service", "restart"]), s.before, A); });
      await scene(v, "restart unloaded", a, async (s) => { await lc("bootout", target); await until(60_000, async () => (await loadedCode()) !== 0); await s.check("t3 service restart, job not loaded", await s.t3(a, ["service", "restart"]), await s.state(), A); });
    }
    await scene(v, "restart inside", a, async (s) => { await s.check("t3 service restart in a T3 terminal", await s.inside(a, ["service", "restart"]), s.before, A); });
    await scene(v, "install inside", a, async (s) => { await s.check("service install of a newer build in a T3 terminal", await s.inside(b, ["service", "install"]), s.before, B); });
    await scene(v, "update inside", a, async (s) => { await s.check("t3 update in a T3 terminal", await s.inside(a, ["update", B, "--yes"]), s.before, B); });
    if (v !== "fixed") {
      await scene(v, "uninstall", a, async (s) => {
        await s.check("service uninstall while running", await s.t3(a, ["service", "uninstall"]), s.before); await sleep(3000); const left = await s.state(); const again = await s.t3(a, ["service", "uninstall"]); let back = null; if (left.pid) { process.kill(left.pid, "SIGKILL"); await sleep(1000); back = !!(await until(30_000, async () => { const x = await s.state(); return x.pid && x.pid !== left.pid && x.server !== "none"; })); }
        out(`CASE ${JSON.stringify({ variant: v, case: "3 s after uninstall", server: left.server, job: left.job, plist: left.plist, secondUninstall: brief(again.text), killedServerComesBack: back })}`);
      });
      await scene(v, "slow", a, async (s) => { const p = s.before.pid; process.kill(p, "SIGSTOP"); const t = setTimeout(() => { try { process.kill(p, "SIGCONT"); } catch {} }, 25_000); await s.check("service install, old server needs about 25 s to stop", await s.t3(b, ["service", "install"]), s.before, B); clearTimeout(t); });
      await scene(v, "stuck", a, async (s) => { process.kill(s.before.pid, "SIGSTOP"); await s.check("service restart, old server never stops by itself", await s.t3(a, ["service", "restart"]), s.before, A); });
      await scene(v, "released updates", oldExe, async (s) => { const m = await s.check("t3 update run by released 0.1.16", await s.t3(oldExe, ["update", A, "--yes"]), s.before, A); await s.check("then service install by the new version", await s.t3(a, ["service", "install"]), m.server === A ? { ...m, pid: 0 } : m, A); });
    }
  }

  // the same in a real Terminal window, for a picture
  for (const v of ["main", "merged"].filter(has)) await scene(v, "picture", exes[v][A], async (s) => {
    const dir = P.dirname(s.base), f = P.join(dir, "show.command"), done = P.join(dir, "done");
    FS.writeFileSync(f, `#!/bin/bash\nprintf '\\e[8;44;132t\\e[3;0;25t'; clear; cd "${dir}"\nexport T3CODE_RELEASE_BASE_URL=${s.mirror} T3CODE_TELEMETRY_ENABLED=0\nJ=${target}\nt3() { "${exes[v][A]}" "$@" --base-dir "${s.base}" 2>&1 | grep -v '^ *at '; return \${PIPESTATUS[0]}; }\nshow() { printf '\\n$ %s\\n' "$1"; eval "$1"; echo "exit code $?"; }\necho "macOS $(sw_vers -productVersion)   build: ${v === "main" ? "current main" : "pull request 26088 merged with main"}   (stack trace lines left out)"\n${v === "main" ? "show 'launchctl bootout --wait $J'\n" : ""}show 'launchctl print $J | grep "pid ="'\nshow 't3 service restart'\nsleep 4\nshow 'launchctl print $J | grep "pid ="'\nshow 't3 service uninstall'\nsleep 2\nshow 'launchctl print $J 2>&1 | grep -E "pid =|Could not"'\nshow 'curl -s -o /dev/null -w "server answers: %{http_code}\\n" http://127.0.0.1:3773/.well-known/t3/environment'\ntouch "${done}"; sleep 30\n`); FS.chmodSync(f, 0o755);
    await run("open", ["-a", "Terminal", f]); const ok = await until(120_000, () => FS.existsSync(done)); await sleep(1500); const shot = P.join(dir, "s.png"); out(`picture ${v}: ${!!ok} ${brief((await run("screencapture", ["-x", shot])).text)}`); if (FS.existsSync(shot)) png(`terminal-${v}`, shot); await run("pkill", ["-x", "Terminal"]); await sleep(1500);
  });

  // the resolved merge: the repo's own tests, and its check
  for (const v of ["merged", "fixed"].filter(has)) { FS.copyFileSync(P.join(HERE, `e2eBoot-${v}.txt`), BOOT); const r = await run("vp", ["test", "run", "src/cloud/bootService.test.ts"], { cwd: SERVER, env: cleanEnv(), ms: 200_000 }); out(`UNIT ${v}: exit ${r.code} ${r.text.match(/(Tests|Test Files) .*|(×|✗|FAIL) .*|AssertionError.*/g)?.slice(0, 25).join(" | ")}`); }
  if (!mac.startsWith("15") && has("merged")) { FS.copyFileSync(P.join(HERE, "e2eBoot-merged.txt"), BOOT); const r = await run("vp", ["run", "check", "apps/server/src/cloud/bootService.ts", "apps/server/src/cloud/bootService.test.ts"], { cwd: REPO, env: cleanEnv(), ms: 300_000 }); out(`CHECK merged: exit ${r.code}`); for (const l of r.text.split("\n").slice(-40)) out(`  ${l.slice(0, 260)}`); }
  http.closeAllConnections(); http.close(); FS.rmSync(root, { recursive: true, force: true });
}, 2_500_000);
