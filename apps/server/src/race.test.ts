// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as Net from "node:net"; import * as DNS from "node:dns/promises"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts";
const L = D.LABEL;
it("a stuck tunnel in the desktop app on macOS", async () => {
  D.os(); const T0 = Date.now(), at = () => `${Math.round((Date.now() - T0) / 1000)}s`;
  // the public identifiers of .env.example, with a relay address that does not exist
  Object.assign(process.env, { T3CODE_CLERK_PUBLISHABLE_KEY: "pk_live_Y2xlcmsudDMuY29kZXMk", T3CODE_CLERK_JWT_TEMPLATE: "t3-relay", T3CODE_CLERK_CLI_OAUTH_CLIENT_ID: "hzxSgY2cH10sDU2r", T3CODE_RELAY_URL: "https://relay.example.invalid" });
  D.build(L); const root = D.tmp("tunnel"), home = P.join(root, "home"), ud = P.join(home, "userdata"); FS.mkdirSync(P.join(ud, "secrets"), { recursive: true });
  const tgz = await D.get("https://github.com/cloudflare/cloudflared/releases/download/2026.10.4/cloudflared-darwin-arm64.tgz", P.join(root, "cf.tgz")); D.sh("tar", ["-xzf", tgz, "-C", root]); const exe = P.join(root, "cloudflared"); FS.chmodSync(exe, 0o755); out(D.sh(exe, ["--version"]).trim());
  // cloudflared's own account-free quick tunnel: real credentials, no address points at this machine's server
  let q = null; try { q = (await (await fetch("https://api.trycloudflare.com/tunnel", { method: "POST", headers: { "content-type": "application/json" } })).json()).result; } catch (e) { out(`${L} no quick tunnel ${e}`); } out(`${L} real tunnel credentials ${!!q?.secret}`);
  const tunnelId = q?.id ?? "11111111-2222-4333-8444-555555555555", port = 3773;
  const config = { providerKind: "cloudflare_tunnel", tunnelId, connectorToken: Buffer.from(JSON.stringify({ a: q?.account_tag ?? "0".repeat(32), t: tunnelId, s: q?.secret ?? Buffer.alloc(32, 7).toString("base64") })).toString("base64") };
  const secret = (n, v) => FS.writeFileSync(P.join(ud, "secrets", `${n}.bin`), JSON.stringify(v)); secret("cloud-endpoint-runtime-config", config); secret("cloud-endpoint-confirmed-origin", { config, origin: { localHttpHost: "127.0.0.1", localHttpPort: port } });
  const hosts = "/etc/hosts", saved = FS.readFileSync(hosts, "utf8"); const flush = () => CP.spawnSync("sudo", ["-n", "sh", "-c", "dscacheutil -flushcache; killall -HUP mDNSResponder"]); const setHosts = (t) => { const r = CP.spawnSync("sudo", ["-n", "tee", hosts], { input: t, encoding: "utf8" }); if (r.status) throw new Error("hosts " + r.stderr); };
  const stub = (on) => { setHosts(on ? `${saved}\n127.0.0.1 region1.v2.argotunnel.com\n10.255.255.1 region2.v2.argotunnel.com\n` : saved); flush(); };
  const REAL = (await DNS.resolve4("region1.v2.argotunnel.com"))[0]; const socks = new Set(); let openEdge = false; const pipe = (c) => { const u = Net.connect(7844, REAL); c.piped = true; u.on("error", () => c.destroy()); c.on("close", () => u.destroy()); u.on("close", () => c.destroy()); c.pipe(u); u.pipe(c); c.resume(); }; const edge = Net.createServer((c) => { c.pause(); c.at = Date.now(); socks.add(c); c.on("error", () => {}); c.on("close", () => socks.delete(c)); if (openEdge) pipe(c); }); await new Promise((r) => edge.listen(7844, "127.0.0.1", r)); stub(true);
  const kill = () => `pkill cloudflared ${CP.spawnSync("pkill", ["-9", "-x", "cloudflared"]).status}`;
  const logFile = () => { try { const f = FS.readdirSync(ud, { recursive: true }).map(String).find((x) => /relay-client\.ndjson$/.test(x)); return f ? FS.readFileSync(P.join(ud, f), "utf8") : ""; } catch { return ""; } };
  const registered = () => logFile().split(/Registered tunnel connection/).length - 1;
  let a;
  try {
    a = await D.launch(root, null, { T3CODE_CLOUDFLARED_PATH: exe, TUNNEL_TRANSPORT_PROTOCOL: "http2", T3CODE_PORT: String(port) }); const { page } = a, started = Date.now(); await a.onboarded(); await K.size(a, 1280, 900); out(`${L} server ${a.state().origin}`);
    const issued = D.deskCli(home, ["auth", "session", "issue", "--token-only"]), token = issued.stdout.trim().split(/\s+/).at(-1); out(`${L} token ${issued.status}`);
    const check = async (label) => { const r = await fetch(`${a.state().origin}/api/connect/reachability`, { method: "POST", headers: { authorization: `Bearer ${token}` } }); const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch {} out(`${L} CHECK ${label} ${at()} http ${r.status}: ${j.status} ${j.cause ?? ""} ${j.reason ?? t.slice(0, 200)} | ${j.hint ?? ""} | ${j.fix ?? ""}${j.readyConnections !== undefined ? ` ready ${j.readyConnections}` : ""}`); return j; };
    const row = async (name) => { await a.go("#/settings/general"); await a.go("#/settings/access"); await sleep(3500); const r = page.locator(".text-destructive").filter({ hasText: /cloudflared|tunnel|Cloudflare/i }).first(); out(`${L} ROW ${name} ${at()} ${await r.count() ? JSON.stringify(await r.innerText()) : `none; ${(await D.text(page)).slice(0, 500)}`}`); if (await r.count()) await r.scrollIntoViewIfNeeded(); await D.shot(page, name); };
    const to = (s) => sleep(Math.max(0, started + s * 1000 - Date.now()));
    await to(35); await check("early"); await to(235); await check("stalled"); await D.part(page, "row-stalled", () => row("row-stalled"));
    for (const round of [1, 2, 3]) {
      await D.until(() => [...socks].some((c) => !c.piped && Date.now() - c.at < 1500 && Date.now() - c.at > 150), 120_000, "a held connection"); const n = registered(), s = Date.now(), ms = () => `+${Date.now() - s} ms`; let answered = "";
      const p = check(`round ${round}: started before the connection`).then((j) => { answered = ms(); return j; }); await sleep(500); openEdge = true; for (const c of [...socks]) if (!c.piped) pipe(c); const ok = await D.until(() => registered() > n, 12_000); const up = ms(); await sleep(300); openEdge = false; for (const c of [...socks]) c.destroy(); const dropped = ms(); const j = await p;
      out(`${L} RACE round ${round}: registered ${!!ok} ${up}, dropped ${dropped}, check answered ${answered}, inside the check ${!!ok && parseInt(dropped.slice(1)) < parseInt(answered.slice(1))}: ${j.reason}`); await check(`round ${round}: next check`);
      if (ok && parseInt(dropped.slice(1)) < parseInt(answered.slice(1))) { await row("row-race"); break; } await sleep(200_000);
    }
    const log = a.log().split("\n").filter((l) => /has not connected|can reach Cloudflare/.test(l)); out(`${L} server log lines ${log.length} ${JSON.stringify(log.slice(-3)).slice(0, 700)}`);
  } finally { setHosts(saved); flush(); await a?.close(); kill(); edge.close(); for (const c of socks) c.destroy(); }
}, 1_800_000);
