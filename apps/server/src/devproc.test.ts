// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep, startServer, freePort } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts"; import * as M from "./e2eMore.ts"; import * as W from "./e2eWs.ts";
const L = K.LABEL;
it("dev servers of a delegated child on macOS", async () => {
  W.dropGitEnv(); D.os(); const exe = await K.claudeExe(); const seen = new Set(), srv = P.join(K.tmp("srv"), "srv.mjs").replaceAll("\\", "/");
  FS.writeFileSync(srv, `import http from "node:http"; http.createServer((q, r) => { r.setHeader("content-type", "text/html"); r.end("<h1>dev</h1>"); }).listen(Number(process.argv[2]), "127.0.0.1");`);
  const api = await K.api({ plan: (said, res, tools) => { if (res.length) { out(`${L} tool answer ${JSON.stringify(res[0]).slice(0, 200)}`); return null; } const m = /CALL delegate_task (\{.*?\}) END/.exec(said); if (m) { const t = tools.find((t) => t.name.endsWith("__delegate_task")); if (!t) { out(`${L} no delegate_task`); return null; } return [t.name, JSON.parse(m[1])]; }
    const c = /CHILD (\w+) (\d+)/.exec(said); if (!c || seen.has(c[2])) return null; seen.add(c[2]); const node = `"${process.execPath.replaceAll("\\", "/")}" "${srv}" ${c[2]}`;
    return ["Bash", c[1] === "nohup" || c[1] === "worktree" ? { command: `nohup ${node} > /dev/null 2>&1 & sleep 2; echo started`, description: "Start" } : c[1] === "background" ? { command: node, description: "Start", run_in_background: true } : { command: "echo nothing to serve", description: "Echo" }]; } });
  const agents = async (pid) => { const rows = (await new Promise((res) => { const p = CP.spawn("ps", ["-axo", "pid=,ppid=,comm="]); let t = ""; p.stdout.on("data", (d) => (t += d)); p.on("close", () => res(t)); })).trim().split("\n").map((l) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l)).filter(Boolean).map((m) => ({ id: +m[1], up: +m[2], name: P.basename(m[3]) })); const mine = new Set([pid]); for (let grew = true; grew; ) { grew = false; for (const r of rows) if (mine.has(r.up) && !mine.has(r.id)) { mine.add(r.id); grew = true; } } return rows.filter((r) => mine.has(r.id) && r.name === "claude").length; };
  await Promise.all(["nohup", "background", "none", "worktree"].map(async (kind) => {
    const root = K.tmp(kind), home = P.join(root, "home"), ud = P.join(home, "userdata"), shop = K.repo(P.join(root, "shop")); FS.mkdirSync(ud, { recursive: true }); FS.writeFileSync(P.join(ud, "settings.json"), JSON.stringify({ providerInstances: K.claudeSettings(exe) }));
    const s = await startServer(home, { ...api.env(root), ...M.apiEnv(api.url) });
    try {
      const add = await M.cliAsync(home, ["project", "add", shop]); if (add.code) throw new Error(add.text); const ws = await W.connect(home, s.origin), pid = W.projectId(home, shop), q = M.db(home); await sleep(8000);
      const up = async (port) => { try { return (await fetch(`http://127.0.0.1:${port}`, { signal: AbortSignal.timeout(2000) })).status; } catch (e) { return e.cause?.code ?? e.message; } };
      const port = await freePort(), idle = await agents(s.child.pid); const parent = await W.launch(ws, pid, { title: `Parent ${kind}`, provider: "claudeAgent", model: "claude-haiku-5-5", root: true, text: `CALL delegate_task ${JSON.stringify({ task: `CHILD ${kind} ${port}`, title: `Child ${kind}`, ...(kind === "worktree" ? { isolation: "worktree" } : {}) })} END` });
      let peak = 0; await K.until(async () => { peak = Math.max(peak, await agents(s.child.pid)); return W.recs(home, "subagents", parent).some((x) => ["completed", "result_available"].includes(x.status)); }, 90_000, "result"); const t0 = Date.now(), log = [];
      for (const at of [1, 8, 12, 30, 60]) { await sleep(Math.max(0, t0 + at * 1000 - Date.now())); log.push(`${at}s port ${await up(port)} claude ${await agents(s.child.pid)}`); }
      const child = q("select payload_json p from orchestration_v2_projection_threads").map((r) => JSON.parse(r.p)).find((t) => t.lineage?.parentThreadId === parent), after = []; if (kind === "worktree") { const w = child?.worktreePath; if (w && w !== shop && FS.existsSync(w)) { FS.rmSync(w, { recursive: true, force: true }); for (const n of [2, 15]) { await sleep(n * 1000); after.push(`port ${await up(port)} t3 ${(await fetch(`${s.origin}/.well-known/t3/environment`)).status}`); } } else after.push(`no own worktree (${w === shop ? "shared" : typeof w})`); }
      out(`${L} | ${kind} | claude before ${idle}, peak ${peak} | after the result: ${log.join("; ")} | settled ${JSON.stringify(child?.settledAt ?? child?.settledOverride ?? null)}${after.length ? ` | worktree deleted from outside: ${after.join("; ")}` : ""}`); ws.close();
    } catch (e) { out(`${L} STOPPED ${kind} ${String(e.stack).slice(0, 700)}`); } finally { await s.stop(); }
  })); api.close();
}, 600_000);
