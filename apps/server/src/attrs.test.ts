// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts"; import * as W from "./e2eWs.ts";
const L = K.LABEL, LF = "line one\nline two\n", CRLF = LF.replaceAll("\n", "\r\n"), hex = (f) => { try { const b = FS.readFileSync(f); return `${b.length} bytes ${b.includes("\r\n") ? "CRLF" : "LF"}`; } catch (e) { return e.code; } };
const run = (cmd, cwd) => new Promise((res, no) => { const c = CP.spawn("/bin/bash", ["-c", cmd], { cwd, stdio: ["ignore", "pipe", "pipe"], env: D.cleanEnv() }); let t = ""; c.stdout.on("data", (d) => (t += d)); c.stderr.on("data", (d) => (t += d)); c.on("exit", (x) => (x ? no(new Error(`${cmd.slice(0, 80)}: ${t.slice(-900)}`)) : res(t))); });
/** Git built from the release source on this Mac. */
async function buildGit(v) { const d = K.tmp("git"); await run(`curl -fsSL https://www.kernel.org/pub/software/scm/git/git-${v}.tar.gz | tar xz && cd git-${v} && make -j6 prefix=${d}/i NO_GETTEXT=1 NO_OPENSSL=1 NO_CURL=1 NO_EXPAT=1 NO_TCLTK=1 NO_PERL=1 NO_PYTHON=1 install`, d); return P.join(d, "i/bin/git"); }
/** A git first on PATH that logs each call, also after the app reads the login shell. */
function shim(real, root) { const z = P.join(root, "z"), b = P.join(z, "bin"), log = P.join(z, "calls"); FS.mkdirSync(b, { recursive: true }); FS.writeFileSync(P.join(b, "git"), `#!/bin/sh\necho "attr=$GIT_ATTR_SOURCE $*" >> '${log}'\nexec '${real}' "$@"\n`, { mode: 0o755 }); for (const f of [".zprofile", ".zshrc"]) FS.writeFileSync(P.join(z, f), `export PATH='${b}':"$PATH"\n`); return { log, env: { PATH: `${b}:${process.env.PATH}`, ZDOTDIR: z, SHELL: "/bin/zsh" } }; }
it("revert after a turn added .gitattributes, on macOS", async () => {
  W.dropGitEnv(); D.os(); const gits = [["system", D.sh("/usr/bin/which", ["git"]).trim()]]; const built = Promise.all(["2.40.1", "2.41.0", "2.42.0"].map(async (v) => { try { gits.push([v, await buildGit(v)]); } catch (e) { out(`${L} git ${v} not built ${e.message}`); } })); await built; D.build(L);
  const one = async ([ver, real]) => {
    const root = K.tmp("attr"), agent = { replay: { driver: "acpRegistry", displayName: "Replay (dev)", enabled: true, config: { source: "local", commandPath: process.execPath, commandArgs: [P.join(D.server, "scripts/dev-replay-agent.ts")] } } };
    const sh = shim(real, root); out(`${L} git ${ver}: ${CP.spawnSync(real, ["--version"], { encoding: "utf8" }).stdout.trim()}`);
    const a = await D.launch(root, { providerInstances: agent }, sh.env); const { page } = a;
    try {
      await a.onboarded(); await K.size(a, 1400, 900); const ws = await W.connect(a.home, a.state().origin);
      const go = async (name, o) => K.part(page, name.replace(/\W+/g, "-"), async () => {
        const repo = P.join(root, name.replace(/\W+/g, "-")); FS.mkdirSync(repo); K.git(repo, "init", "-q", "-b", "main"); K.git(repo, "config", "core.autocrlf", String(o.autocrlf ?? false)); for (const [f, c] of Object.entries(o.files)) FS.writeFileSync(P.join(repo, f), c); K.git(repo, "add", "."); K.git(repo, "commit", "-qm", "init"); for (const [f, c] of Object.entries(o.ignored ?? {})) FS.writeFileSync(P.join(repo, f), c); o.prepare?.(repo);
        K.must(a.home, ["project", "add", repo]); const pid = W.projectId(a.home, repo); const t = await W.launch(ws, pid, { title: name, provider: "replay", model: "approval", mode: "approval-required", root: o.root, text: "Edit the notes" });
        const ask = await K.until(() => W.recs(a.home, "runtime_requests", t).find((r) => r.status === "pending"), 60_000, "approval"); const cwd = o.root ? repo : W.worktree(a.home, t); const target = P.join(cwd, o.target); const before = hex(target); o.turn(cwd);
        if (o.ui) { await a.go(`#/${a.environmentId}/${t}`); await sleep(2500); await K.shot(page, `${name.replace(/\W+/g, "-")}-approval`); }
        await ws.call("orchestration.dispatchCommand", { type: "runtime-request.respond", commandId: W.uid(), threadId: t, requestId: ask.id, decision: "accept" });
        const cp = await K.until(() => { const c = W.recs(a.home, "checkpoints", t), end = c.find((x) => x.runId && x.status === "ready"); return end && c.find((x) => x.id === end.parentCheckpointId) && { end, start: c.find((x) => x.id === end.parentCheckpointId) }; }, 60_000, "checkpoint"); await sleep(1500); const turned = hex(target);
        if (o.ui) { await page.getByRole("button", { name: "Edit from here" }).first().click({ force: true }); await sleep(700); await page.getByRole("button", { name: "Revert files too" }).click(); }
        else await ws.call("orchestration.dispatchCommand", { type: "checkpoint.rollback", restoreFiles: true, commandId: W.uid(), threadId: t, scopeId: cp.start.scopeId, checkpointId: cp.start.id });
        await K.until(() => { const s = W.recs(a.home, "runs", t)[0]?.status; return s === "rolled_back" || W.recs(a.home, "threads", t)[0]?.rollbackFailure; }, 30_000); await sleep(1200);
        const st = CP.spawnSync("git", ["-C", cwd, "status", "--porcelain"], { encoding: "utf8" }).stdout.trim().replace(/\n/g, ","), diff = CP.spawnSync("git", ["-C", cwd, "diff", "--numstat"], { encoding: "utf8" }).stdout.trim().replace(/\s+/g, " ");
        out(`${L} git ${ver} | ${name} | before ${before} | turn ${turned} | reverted ${hex(target)} | same bytes ${o.want.equals(FS.readFileSync(target))} | attributes file ${FS.existsSync(P.join(cwd, ".gitattributes"))} | status "${st}" numstat "${diff}" | run ${W.recs(a.home, "runs", t)[0]?.status} ${JSON.stringify(W.recs(a.home, "threads", t)[0]?.rollbackFailure ?? null)}`);
        if (o.ui) { await sleep(2000); out(`${L} screen ${await K.tail(page, 350)}`); await K.shot(page, `${name.replace(/\W+/g, "-")}-reverted`); }
      });
      const add = (rule, staged) => (cwd) => { FS.writeFileSync(P.join(cwd, ".gitattributes"), rule); if (staged) K.git(cwd, "add", ".gitattributes"); FS.appendFileSync(P.join(cwd, "notes.txt"), "line three\n"); };
      const utf16 = Buffer.from("Get-Date\n", "utf16le");
      await go("LF file, new eol=crlf rule", { files: { "notes.txt": LF }, target: "notes.txt", want: Buffer.from(LF), turn: add("* text eol=crlf\n"), ui: ver === "system" });
      await go("LF file, staged eol=crlf rule", { files: { "notes.txt": LF }, target: "notes.txt", want: Buffer.from(LF), turn: add("* text eol=crlf\n", true) });
      await go("autocrlf on, new eol=lf rule", { autocrlf: true, files: { "notes.txt": CRLF }, target: "notes.txt", want: Buffer.from(CRLF), turn: add("* text eol=lf\n") });
      await go("rule already committed", { files: { ".gitattributes": "* text eol=crlf\n", "notes.txt": CRLF }, target: "notes.txt", want: Buffer.from(CRLF), turn: (cwd) => FS.appendFileSync(P.join(cwd, "notes.txt"), "line three\r\n") });
      await go("ignored rule in another folder", { files: { "notes.txt": LF, ".gitignore": "docs/.gitattributes\n", "docs/a.md": "a\n" }, target: "notes.txt", want: Buffer.from(LF), turn: (cwd) => { FS.writeFileSync(P.join(cwd, "docs/.gitattributes"), "* text\n"); add("* text eol=crlf\n")(cwd); } });
      if (["system", "2.41.0"].includes(ver)) {
        // Git ignores the rule, so a setup script brings it into the worktree before the first snapshot.
        await ws.call("server.updateSettings", { patch: { defaultProjectScripts: [{ id: "setup", name: "Setup", icon: "play", runOnWorktreeCreate: true, async: false, command: 'cp "$T3CODE_PROJECT_ROOT/.gitattributes" "$T3CODE_PROJECT_ROOT/run.ps1" "$T3CODE_WORKTREE_PATH/"' }] } });
        const rule = { files: { ".gitignore": "/.gitattributes\n" }, ignored: { ".gitattributes": "*.ps1 text working-tree-encoding=UTF-16LE\n", "run.ps1": utf16 }, prepare: (r) => { K.git(r, "add", "run.ps1"); K.git(r, "commit", "-qm", "script"); }, target: "run.ps1", want: utf16 };
        const edit = (cwd) => FS.writeFileSync(P.join(cwd, "run.ps1"), Buffer.from("Get-Date\nexit\n", "utf16le")), open = (cwd) => FS.writeFileSync(P.join(cwd, ".gitignore"), "# none\n");
        await go("ignored UTF-16 rule", { ...rule, turn: edit });
        await go("ignored UTF-16 rule, ignore line removed", { ...rule, turn: (cwd) => { open(cwd); edit(cwd); } });
        await go("ignored UTF-16 rule, ignore edit staged", { ...rule, turn: (cwd) => { open(cwd); K.git(cwd, "add", ".gitignore"); edit(cwd); } });
      }
      ws.close();
    } finally { await a.close(); const c = FS.existsSync(sh.log) ? FS.readFileSync(sh.log, "utf8").split("\n") : []; out(`${L} git ${ver} | calls through this git ${c.length}, restores ${c.filter((x) => / restore /.test(x)).length}, with attribute source ${c.filter((x) => / restore /.test(x) && /^attr=\w/.test(x)).length}`); }
  };
  await one(gits[0]); await Promise.all(gits.slice(1).map((g) => one(g).catch((e) => out(`${L} STOPPED git ${g[0]} ${String(e.stack).slice(0, 700)}`))));
}, 2_000_000);
