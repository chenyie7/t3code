// @ts-nocheck -- throwaway e2e proof
import * as FS from "node:fs"; import * as P from "node:path"; import { DatabaseSync } from "node:sqlite"; import { it } from "vite-plus/test"; import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts";
const L = K.LABEL;
it("provider cancels in the macOS desktop app", async () => {
  D.os(); D.build(L); const root = K.tmp("cancel"), proj = K.repo(P.join(root, "shop")), hold = P.join(root, "hold"); FS.mkdirSync(hold);
  const a = await D.launch(root, { providerInstances: D.acp(hold), defaultRuntimeMode: "approval-required" }, { E2E_HOLD: hold }); const { page } = a;
  try {
    D.deskCli(a.home, ["project", "add", proj]); await a.onboarded(); await K.size(a, 1200, 800);
    const start = (model) => K.start(a.home, proj, `Deploy the shop (${model})`, "e2e", model, "--title", `Deploy ${model}`);
    const seen = async (n) => { const t = (await K.text(page)).split("\n").map((l) => l.trim()).filter((l) => /Stopped by|You stopped|Worked for|Gestoppt|Anbieter|Step \d+ of|npm run deploy|Declined|Approved|Ran /.test(l)); out(`${L} ${n}: ${JSON.stringify([...new Set(t)].slice(0, 14))}`); await K.shot(page, n); };
    const open = async (id) => { await a.go(`#/${a.environmentId}/${id}`); };
    const buttons = async () => (await page.getByRole("button").filter({ visible: true }).allInnerTexts()).map((s) => s.trim()).filter(Boolean).slice(-14);
    await K.part(page, "silent", async () => { await open(await start("cancel-1")); await sleep(6000); await seen("silent-cancel"); });
    await K.part(page, "tool", async () => { await open(await start("toolcancel-1")); await sleep(6500); await seen("tool-cancel"); });
    let approved; for (const [n, re] of [["decline", /^Decline/], ["approve", /^(Approve|Allow)/]]) await K.part(page, n, async () => { const id = await start("ask-1"); await open(id); const b = page.getByRole("button", { name: re }).filter({ visible: true }).first(); await b.waitFor({ timeout: 20_000 }).catch(async (e) => { out(`${L} buttons ${JSON.stringify(await buttons())}`); throw e; }); await b.click(); await sleep(6000); await seen(`ask-${n}`); approved = id; });
    await K.part(page, "stop", async () => { await open(await start("work-600")); await K.until(async () => /Working for/.test(await K.text(page)), 20_000, "work"); await sleep(3000); await page.getByRole("button", { name: /^Stop generation/ }).filter({ visible: true }).first().click(); await sleep(4000); await seen("user-stop"); });
    await K.part(page, "reply", async () => { await open(await start("reply-1")); await sleep(5000); await seen("plain-reply"); });
    const set = (n) => FS.writeFileSync(P.join(hold, n), ""), free = (n) => FS.rmSync(P.join(hold, n), { force: true }), hit = (n) => K.until(() => FS.existsSync(P.join(hold, `${n}.hit`)), 20_000, `${n} held`);
    const reset = () => { for (const f of FS.readdirSync(hold)) FS.rmSync(P.join(hold, f), { force: true }); };
    const db = (id) => { const d = new DatabaseSync(P.join(a.home, "userdata", "statev2.sqlite"), { readOnly: true }); try { return JSON.stringify({ runs: d.prepare("SELECT status FROM orchestration_v2_projection_runs WHERE thread_id = ?").all(id).map((r) => r.status), items: d.prepare("SELECT type, status FROM orchestration_v2_projection_turn_items WHERE thread_id = ? AND type IN ('run_interrupt_request','run_interrupt_result','system_notice')").all(id).map((r) => `${r.type}:${r.status}`) }); } finally { d.close(); } };
    const stopButton = () => page.getByRole("button", { name: /^Stop generation/ }).filter({ visible: true }).first(), stopping = async () => (await page.getByRole("button", { name: /^Stopping/ }).filter({ visible: true }).count()) > 0;
    const late = async () => { reset(); set("end"); await sleep(1200); reset(); const id = await start("late-1"); await open(id); await K.until(async () => /Deploy part 1 is running/.test(await K.text(page)), 20_000, "late work"); await sleep(1000); return id; };
    await K.part(page, "steer", async () => { await D.client(page, { followUpBehavior: "steer" }); await page.reload(); await sleep(2500); const id = await late(); set("begin"); await K.say(page, "Use the blue button"); await sleep(1500); out(`${L} steer typed ${db(id)}`); set("go1"); await hit("begin"); await sleep(3000); out(`${L} steer sent ${db(id)} part 2 ${/Deploy part 2/.test(await K.text(page))}`); await stopButton().click(); await sleep(1500); out(`${L} steer stop pressed ${db(id)} stopping ${await stopping()}`); free("begin"); await sleep(3000); out(`${L} steer old turn written off ${db(id)} stopping ${await stopping()}`); await seen("steer-mid"); set("go2"); await sleep(6000); out(`${L} steer end ${db(id)} stopping ${await stopping()}`); await seen("steer-end"); });
    reset();
    await K.part(page, "german", async () => { await page.evaluate(async () => { const now = (await window.desktopBridge.getClientSettings()) ?? {}; await window.desktopBridge.setClientSettings({ ...now, language: "de" }); }); await page.reload(); await sleep(3500); await open(approved); await sleep(2500); const row = page.getByText(/Anbieter/).filter({ visible: true }).last(); if (await row.count()) { await row.click(); await sleep(1000); } await seen("german"); });
  } finally { await a.close(); }
}, 900_000);
