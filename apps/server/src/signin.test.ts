// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as Http from "node:http"; import * as OS from "node:os"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep, startServer } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts"; import * as M from "./e2eMore.ts"; import * as W from "./e2eWs.ts";
const L = K.LABEL, MODEL = "gpt-6.2-sol";
const holds = () => { let free; const o = { wait: null, arm: () => { o.wait = new Promise((r) => (free = r)); }, free: () => free?.() }; o.arm(); return o; };
/** Local Responses API: logs the key of every request and keeps a HOLD prompt open until it is freed. */
async function openai(hold) {
  const reqs = []; let n = 0;
  const s = Http.createServer((q, r) => { let b = ""; q.on("data", (d) => (b += d)).on("end", async () => {
    if (q.method !== "POST" || !/\/responses/.test(q.url)) { r.writeHead(200, { "content-type": "application/json" }); return r.end('{"models":[],"data":[]}'); }
    let j = {}; try { j = JSON.parse(b); } catch {} const last = (j.input ?? []).filter((x) => x.role === "user").at(-1), said = (last?.content ?? []).map((y) => y.text ?? "").join("\n"); const e0 = { key: String(q.headers.authorization ?? "none").replace("Bearer ", ""), said }; reqs.push(e0);
    r.writeHead(200, { "content-type": "text/event-stream" }); const e = (type, d) => r.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`), id = `resp_${++n}`; e("response.created", { response: { id } }); const held = /HOLD/.test(said); if (held) await hold.wait;
    const item = { type: "message", id: `m_${n}`, role: "assistant", status: "completed", content: [{ type: "output_text", text: held ? "The held answer arrived." : "Done.", annotations: [] }] };
    e("response.output_item.done", { output_index: 0, item }); e("response.completed", { response: { id, output: [item], usage: { input_tokens: 10, input_tokens_details: { cached_tokens: 0 }, output_tokens: 5, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 15 } } }); r.end();
  }); });
  await new Promise((res) => s.listen(0, "127.0.0.1", res)); return { reqs, url: `http://127.0.0.1:${s.address().port}`, close: () => { s.closeAllConnections(); s.close(); } };
}
const settle = async (page) => { await page.getByRole("button", { name: /^(Sign in|Change account|Retry sign-in|Cancel sign-in)$/ }).first().waitFor({ timeout: 45_000 }); await sleep(800); };
const options = async (page) => { const s = page.getByLabel("Sign-in method"); if (!(await s.count())) return []; await s.click(); await sleep(500); const o = await page.getByRole("option").allInnerTexts(); await page.keyboard.press("Escape"); await sleep(400); return o; };
const pick = async (page, name) => { await page.getByLabel("Sign-in method").click(); await page.getByRole("option", { name, exact: true }).click(); await sleep(400); };
const begin = (page) => page.getByRole("button", { name: /^(Sign in|Change account|Retry sign-in)$/ }).first().click();
const account = async (page) => (await K.text(page)).replace(/\n+/g, " / ").match(/\/ Account \/.{0,260}/)?.[0] ?? "no account row";
const runState = (home, t) => W.recs(home, "runs", t).map((r) => r.status).join(",");

it("sign-in on macOS", async () => {
  W.dropGitEnv(); D.os(); const [codex, claude] = await Promise.all([K.codexExe(), K.claudeExe()]); D.build(L);
  const hold = holds(), hold2 = holds(), api = await openai(hold);
  const capi = await M.claudeApi((j, fresh) => { const held = /HOLD/.test(fresh) && (j.tools ?? []).length > 3; return { blocks: [{ type: "text", text: held ? "The held answer arrived." : "Done." }], wait: held ? hold2.wait : undefined }; });
  const root = K.tmp("sign"), proj = K.repo(P.join(root, "acme")), ch = P.join(root, "codex"), slow = P.join(root, "slow"); FS.mkdirSync(ch); FS.mkdirSync(P.join(root, "claude"));
  FS.writeFileSync(P.join(ch, "auth.json"), '{"auth_mode":"apikey","OPENAI_API_KEY":"made-up-key-one"}');
  FS.writeFileSync(P.join(ch, "config.toml"), `model = "${MODEL}"\nmodel_provider = "local"\ncli_auth_credentials_store = "file"\n[model_providers.local]\nname = "local"\nbase_url = "${api.url}/v1"\nwire_api = "responses"\nrequires_openai_auth = true\nsupports_websockets = false\nrequest_max_retries = 0\nstream_max_retries = 0\n`);
  // The real CLI; only while the "slow" file exists, its answer to an API key sign-in comes 8 s late.
  const px = P.join(root, "px.mjs"), bin = P.join(root, "codex-px"); FS.writeFileSync(px, `import{spawn}from"node:child_process";import fs from"node:fs";import rl from"node:readline";const c=spawn(${JSON.stringify(codex)},process.argv.slice(2),{stdio:["pipe","pipe","inherit"]});let late=null;rl.createInterface({input:process.stdin}).on("line",(l)=>{try{const m=JSON.parse(l);if(m.method==="account/login/start"&&m.params?.type==="apiKey"&&fs.existsSync(${JSON.stringify(slow)}))late=m.id}catch{}c.stdin.write(l+"\\n")}).on("close",()=>c.stdin.end());rl.createInterface({input:c.stdout}).on("line",(l)=>{let id;try{const m=JSON.parse(l);if(m.method===undefined)id=m.id}catch{}if(late!==null&&id===late){setTimeout(()=>process.stdout.write(l+"\\n"),8000);return}process.stdout.write(l+"\\n")});c.on("exit",(x)=>setTimeout(()=>process.exit(x??1),50));for(const s of["SIGTERM","SIGINT"])process.on(s,()=>c.kill(s));\n`); FS.writeFileSync(bin, `#!/bin/sh\nexec '${process.execPath}' '${px}' "$@"\n`, { mode: 0o755 });
  const savedKey = () => { try { return JSON.parse(FS.readFileSync(P.join(ch, "auth.json"), "utf8")).OPENAI_API_KEY; } catch { return "none"; } };
  const a = await D.launch(root, { providerInstances: { codex: { driver: "codex", displayName: "Codex", enabled: true, config: { enabled: true, binaryPath: bin, homePath: ch, customModels: [MODEL] } }, ...K.claudeSettings(claude) } }, { ...M.apiEnv(capi.url), CLAUDE_CONFIG_DIR: P.join(root, "claude"), CODEX_HOME: ch }); const { page } = a;
  const providers = async (id) => { await a.go(`#/settings/providers?instanceId=${id}`); await settle(page); };
  const thread = async (t) => { await a.go(`#/${a.environmentId}/${t}`); await sleep(2500); };
  try {
    await a.onboarded(); await K.size(a, 1300, 850); K.must(a.home, ["project", "add", proj]); let t1;
    await K.part(page, "codex-cancel", async () => {
      t1 = await K.start(a.home, proj, "HOLD one", "codex", MODEL, "--title", "Codex turn"); await K.until(() => api.reqs.some((r) => /HOLD one/.test(r.said)), 60_000, "codex request"); out(`${L} codex turn open, key ${api.reqs.at(-1).key}, run ${runState(a.home, t1)}`);
      await providers("codex"); out(`${L} desktop sign-in methods ${JSON.stringify(await options(page))}`); await pick(page, "API key"); await begin(page); await page.getByRole("button", { name: "Cancel sign-in" }).waitFor({ timeout: 40_000 }); await sleep(3000); out(`${L} codex sign-in open: run ${runState(a.home, t1)}`); await page.getByRole("button", { name: "Cancel sign-in" }).click(); await sleep(3000); out(`${L} codex sign-in cancelled: run ${runState(a.home, t1)}`);
      hold.free(); await sleep(5000); await thread(t1); const x = await K.text(page); out(`${L} codex turn after the cancel: run ${runState(a.home, t1)}, held answer shown ${x.includes("The held answer arrived.")}, stream error shown ${/closed unexpectedly/.test(x)}, saved key ${savedKey()}`); await K.shot(page, "codex-cancel");
    });
    const ask = async (msg) => { await thread(t1); const n = api.reqs.length; await K.say(page, msg); await K.until(() => api.reqs.slice(n).some((r) => r.said.includes(msg)), 60_000, `request for ${msg}`); await sleep(2500); return api.reqs.slice(n).filter((r) => r.said.includes(msg)).map((r) => r.key).join(","); };
    const enter = async (key) => { await providers("codex"); await pick(page, "API key"); await begin(page); const f = page.getByLabel("OpenAI API key"); await f.waitFor({ timeout: 40_000 }); await f.fill(key); await page.getByRole("button", { name: "Connect", exact: true }).click(); };
    await K.part(page, "codex-newkey", async () => { await enter("made-up-key-two"); await K.until(() => savedKey() === "made-up-key-two", 40_000, "saved key"); await sleep(4000); out(`${L} new key entered: ${(await account(page)).slice(0, 160)}`); out(`${L} next turn uses ${await ask("second question")}, run ${runState(a.home, t1)}`); });
    await K.part(page, "codex-latecancel", async () => { FS.writeFileSync(slow, ""); await enter("made-up-key-three"); await K.until(() => savedKey() === "made-up-key-three", 40_000, "saved key three"); await page.getByRole("button", { name: "Cancel sign-in" }).click(); await sleep(3000); FS.rmSync(slow); out(`${L} cancelled after Codex saved ${savedKey()}: ${(await account(page)).slice(0, 160)}`); out(`${L} next turn uses ${await ask("third question")}, run ${runState(a.home, t1)}`); });
    await K.part(page, "codex-browser", async () => { const port = () => CP.spawnSync("lsof", ["-nP", "-iTCP:1455", "-sTCP:LISTEN", "-Fc"], { encoding: "utf8" }).stdout.trim().split("\n").filter((x) => x[0] === "c").join(",") || "none"; await providers("codex"); await pick(page, "ChatGPT account"); await begin(page); await page.getByRole("button", { name: "Open browser" }).waitFor({ timeout: 40_000 }); await sleep(800); out(`${L} real Codex on the same Mac: listener on 1455 ${port()}, paste field ${await page.locator("#provider-callback-codex").count()}`); await K.shot(page, "codex-same-mac"); await page.getByRole("button", { name: "Cancel sign-in" }).click(); await sleep(3000); out(`${L} after cancel: listener ${port()}`); });
    await K.part(page, "claude-cancel", async () => {
      const t2 = await K.start(a.home, proj, "HOLD two", "claudeAgent", "claude-haiku-5-5", "--title", "Claude turn"); await K.until(() => runState(a.home, t2).includes("running"), 60_000, "claude turn"); await sleep(6000); await providers("claudeAgent"); await begin(page); await page.getByRole("button", { name: "Cancel sign-in" }).waitFor({ timeout: 40_000 }); await sleep(6000); out(`${L} claude sign-in open: run ${runState(a.home, t2)} ${(await account(page)).slice(0, 160)}`);
      const c = page.getByRole("button", { name: "Cancel sign-in" }); out(`${L} claude sign-in still open ${await c.count()}`); if (await c.count()) await c.click(); await sleep(3000); hold2.free(); await sleep(6000); await thread(t2); const x = await K.text(page); out(`${L} claude turn after the cancel: run ${runState(a.home, t2)}, held answer shown ${x.includes("The held answer arrived.")}, stream error shown ${/closed unexpectedly/.test(x)}`); await K.shot(page, "claude-cancel");
    });
  } finally { hold.free(); hold2.free(); await a.close(); api.close(); capi.close(); }

  // Another address: the built server on the LAN address, Google Chrome as the other machine's browser.
  const ip = Object.values(OS.networkInterfaces()).flat().find((x) => x.family === "IPv4" && !x.internal)?.address, r2 = K.tmp("remote"), home = P.join(r2, "home"), ud = P.join(home, "userdata"), log = P.join(r2, "peer.log"), peer = P.join(r2, "codex"); FS.mkdirSync(ud, { recursive: true }); FS.writeFileSync(log, "");
  FS.writeFileSync(peer, `#!/bin/sh\ncase "$1" in --version|-V) echo "codex-cli 0.180.0"; exit 0;; esac\nT3_CODEX_LOGIN_SCENARIO=redirect T3_CODEX_LOGIN_LOG='${log}' exec '${process.execPath}' '${P.join(import.meta.dirname, "e2ePeer.mjs")}' "$@"\n`, { mode: 0o755 }); FS.mkdirSync(P.join(r2, "ch"));
  FS.writeFileSync(P.join(ud, "settings.json"), JSON.stringify({ providerInstances: { codex: { driver: "codex", displayName: "Codex", enabled: true, config: { enabled: true, binaryPath: peer, homePath: P.join(r2, "ch") } } } }));
  const s = await startServer(home, { E2E_BIN: P.join(D.server, "dist/bin.mjs"), E2E_HOST: "0.0.0.0" }); let b;
  try {
    b = await D.pw().chromium.launch({ channel: "chrome", headless: true }); out(`${L} chrome ${b.version()}, lan address found ${!!ip}`); const pg = await (await b.newContext({ viewport: { width: 1300, height: 850 } })).newPage();
    await K.part(pg, "remote", async () => {
      const p = D.deskCli(home, ["pair"]), token = /#token=([^\s\x1b]+)/.exec(p.stdout + p.stderr)?.[1]; const base = `http://${ip}:${s.port}`; await pg.goto(`${base}/pair#token=${token}`); await sleep(6000); await pg.goto(`${base}/settings/providers?instanceId=codex`); await sleep(5000);
      if (!(await pg.getByLabel("Sign-in method").count())) { out(`${L} remote page ${(await K.text(pg)).replace(/\n+/g, " / ").slice(0, 400)}`); await K.shot(pg, "remote-start"); }
      await settle(pg); const o = await options(pg); out(`${L} remote sign-in methods ${JSON.stringify(o)}`);
      if (!o.includes("Browser sign-in")) { await begin(pg); await sleep(4000); out(`${L} remote default: ${(await account(pg)).slice(0, 200)}`); await K.shot(pg, "remote-default"); return; }
      await pick(pg, "Browser sign-in"); await begin(pg); const f = pg.locator("#provider-callback-codex"); await f.waitFor({ timeout: 40_000 }); await K.shot(pg, "remote-browser"); const port = FS.readFileSync(`${log}.port`, "utf8"), url = (q, x = port) => `http://localhost:${x}/auth/callback?${q}`; const send = async (u) => { await f.fill(u); await pg.getByRole("button", { name: "Continue", exact: true }).click(); await sleep(2500); return `${(await pg.getByRole("alert").allInnerTexts()).join(" ")} | ${(await account(pg)).slice(0, 120)}`; };
      out(`${L} remote stale url: ${await send(url("code=ok&state=old"))}`); await K.shot(pg, "remote-stale"); out(`${L} remote redirect that leaves Codex: ${await send(url("code=external&state=s"))}`); out(`${L} remote valid url: ${await send(url("code=ok&state=s"))}`); await sleep(2000); out(`${L} remote end: ${(await account(pg)).slice(0, 160)}`); await K.shot(pg, "remote-done");
    });
  } catch (e) { out(`${L} STOPPED remote ${String(e.stack ?? e).slice(0, 900)}`); } finally { await b?.close(); await s.stop(); }
}, 1_800_000);
