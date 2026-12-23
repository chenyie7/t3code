// @ts-nocheck -- throwaway e2e proof
import * as FS from "node:fs"; import * as Zlib from "node:zlib"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts"; import * as W from "./e2eWs.ts"; import * as M from "./e2eMore.ts";
const L = K.LABEL;
it("steers after a provider switch, fork or retry, Claude receiving", async () => {
  D.os(); const [exe] = await Promise.all([K.claudeExe(), Promise.resolve().then(() => D.build(L))]);
  const root = K.tmp("switch"), shop = K.repo(P.join(root, "shop")), slow = P.join(root, "slow"), fail = P.join(root, "fail"), px = P.join(root, "claude-px.mjs");
  FS.writeFileSync(P.join(shop, ".git", "hooks", "post-checkout"), '#!/bin/sh\n[ "$3" = 1 ] && [ -f .git ] && sleep 14\nexit 0\n');
  // Real claude.exe; "slow" holds a session's start for 14 s, "fail" ends it at once.
  FS.writeFileSync(px, `import {spawn} from "node:child_process";import fs from "node:fs";const a=process.argv.slice(2),turn=a.includes("stream-json")&&process.cwd().toLowerCase().includes("shop")||fs.existsSync(".git")&&a.includes("stream-json");if(turn&&fs.existsSync(${JSON.stringify(fail)})){console.error("held back for the check");process.exit(1)}setTimeout(()=>{const c=spawn(${JSON.stringify(exe)},a,{stdio:"inherit"});c.on("exit",x=>process.exit(x??1))},turn&&fs.existsSync(${JSON.stringify(slow)})?14000:0);\n`);
  const png = P.join(root, "form.png"); const ch = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(Zlib.crc32(b)); return Buffer.concat([l, b, c]); }; const hd = Buffer.alloc(13); hd.writeUInt32BE(200, 0); hd.writeUInt32BE(120, 4); hd[8] = 8; hd[9] = 2; FS.writeFileSync(png, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch("IHDR", hd), ch("IDAT", Zlib.deflateSync(Buffer.alloc((200 * 3 + 1) * 120, 0))), ch("IEND", Buffer.alloc(0))]));
  const ctl = P.join(root, "ctl"), held = { held: { driver: "acpRegistry", displayName: "Held", enabled: true, config: { source: "local", commandPath: process.execPath, commandArgs: [P.join(import.meta.dirname, "e2eHeld.mjs"), ctl, slow, fail] } } };
  const api = await K.api(); const a = await D.launch(root, { providerInstances: { ...K.claudeSettings(exe), ...held } }, api.env(root)); const { page } = a, claude = { instanceId: "claudeAgent", model: "claude-haiku-5-5" }, other = { instanceId: "held", model: "reply-1" };
  const prompts = () => (FS.existsSync(`${ctl}.prompts`) ? FS.readFileSync(`${ctl}.prompts`, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l).text).map((t) => ({ raw: t, said: t, images: (t.match(/\[(image|resource_link|resource)\b[^\]]*\]|form\.png" is saved/g) ?? []).length })) : []);
  const runs = (id) => W.recs(a.home, "runs", id).sort((x, y) => x.ordinal - y.ordinal), state = (id) => runs(id).map((r) => `${r.ordinal}:${r.providerInstanceId}:${r.status}${r.steerWhenReadyRunId ? "(steer waiting)" : ""}`).join(" ");
  const intents = (id) => W.recs(a.home, "turn_items", id).filter((i) => i.type === "user_message").map((i) => `${i.text.slice(0, 30)} [${i.status}/${i.inputIntent}]`);
  let ws; try {
    K.must(a.home, ["project", "add", shop]); await a.onboarded(); await K.size(a); ws = await W.connect(a.home, a.state().origin); const project = W.projectId(a.home, shop);
    const cmd = (c) => ws.call("orchestration.dispatchCommand", { commandId: W.uid(), ...c });
    const open = async (id) => { await a.go(`#/${a.environmentId}/${id}`); await sleep(2500); };
    const worktree = (id, text) => ws.call("orchestration.launchThread", { commandId: W.uid(), creationSource: "web", threadId: id, reuseExistingThread: true, projectId: project, title: "Login", modelSelection: claude, runtimeMode: "full-access", interactionMode: "default", workspaceStrategy: { type: "worktree", baseRef: "main", branch: `t3/${W.uid().slice(0, 8)}` }, initialMessage: { messageId: W.uid(), text, attachments: [] } });
    const walk = async (name, id, sendFirst, seen) => {
      const n0 = seen().length; await sendFirst(); await sleep(1200); out(`${L} ${name} first message sent: ${state(id)}`);
      await page.locator('form[data-chat-composer-form] input[type="file"]').first().setInputFiles(png); await sleep(1500); await K.say(page, "also check the signup form"); await sleep(500); await K.say(page, "then update the readme"); await sleep(500);
      out(`${L} ${name} while it is held: ${state(id)}; requests ${seen().length - n0}`); await K.shot(page, `${name}-held`);
      await K.until(() => seen().length > n0, 70_000, "first request"); FS.rmSync(slow, { force: true }); await sleep(12_000);
      for (const [i, r] of seen().slice(n0).entries()) { const last = r.raw.slice(Math.max(0, r.raw.lastIndexOf('"role":"user"'))), at = ["login page is broken", "Fix the login form", "also check the signup form", "then update the readme"].map((t) => last.indexOf(t)); out(`${L} ${name} request ${i + 1}: earlier talk, first message, steer 1, steer 2 at ${JSON.stringify(at)}, in order ${at.every((x, k) => x >= 0 && (k === 0 || x > at[k - 1]))}, images ${r.images}, end of prompt ${JSON.stringify(r.said.replace(/\s+/g, " ").slice(-170))}`); }
      out(`${L} ${name} end: ${state(id)}; ${JSON.stringify(intents(id))}`); await K.shot(page, `${name}-after`);
    };
    const talk = () => K.start(a.home, shop, "The login page is broken", "claudeAgent", "claude-haiku-5-5", "--wait");
    const hold = async () => { FS.writeFileSync(slow, "1"); await K.say(page, "Fix the login form"); };
    const forked = async () => { const from = await talk(), id = W.uid(); await cmd({ type: "thread.fork", createdBy: "user", creationSource: "web", sourceThreadId: from, targetThreadId: id, sourcePoint: { type: "latest_stable" } }); await sleep(1500); return id; };
    const toHeld = (id) => cmd({ type: "thread.model-selection.set", threadId: id, modelSelection: other }), cl = () => api.reqs;
    await K.part(page, "fork-worktree-claude", async () => { const id = await forked(); await open(id); let done; await walk("fork-worktree-claude", id, async () => { done = worktree(id, "Fix the login form").catch((e) => out(`${L} launch ${String(e).slice(0, 300)}`)); }, cl); await done; });
    await K.part(page, "switch", async () => { const id = await talk(); await toHeld(id); await open(id); await walk("switch", id, hold, prompts); });
    await K.part(page, "fork", async () => { const id = await forked(); await toHeld(id); await open(id); await walk("fork", id, hold, prompts); });
    await K.part(page, "retry", async () => { FS.writeFileSync(fail, "1"); const id = await K.start(a.home, shop, "The login page is broken", "held", "reply-1"); await K.until(() => /failed|error/.test(state(id)), 60_000, "failed start"); out(`${L} retry after the failed start: ${state(id)}`); FS.rmSync(fail); await open(id); await walk("retry", id, hold, prompts); });
  } finally { ws?.close(); await a.close(); api.close(); }
}, 1_200_000);
