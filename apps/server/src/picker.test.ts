// @ts-nocheck -- throwaway e2e proof
import * as FS from "node:fs"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts";
const L = D.LABEL;
it("model picker while a worktree is set up", async () => {
  D.os(); const exe = await K.claudeExe(); D.build(L); const root = D.tmp("pick"), home = P.join(root, "home"), shop = D.gitRepo(P.join(root, "shop"));
  FS.writeFileSync(P.join(shop, ".git", "hooks", "post-checkout"), '#!/bin/sh\n[ "$3" = 1 ] && [ -f .git ] && sleep 100\nexit 0\n', { mode: 0o755 });
  const api = await K.api(), one = K.claudeSettings(exe).claudeAgent;
  const a = await D.launch(root, { providerInstances: { claudeAgent: one, claude_two: { ...one, displayName: "Claude Two" }, ...D.acp(null) } }, api.env(root)), { page } = a; await a.onboarded(); D.addProject(home, shop); await K.size(a, 1440, 900);
  const picker = () => page.locator('[data-chat-provider-model-picker="true"]').filter({ visible: true }).last(), content = page.locator('[data-model-picker-content="true"]');
  const openPicker = async () => { if (!(await content.count())) await picker().click(); await content.waitFor({ timeout: 8000 }); await sleep(600); };
  const rail = () => page.locator("[data-model-picker-provider]").evaluateAll((e) => e.map((x) => { const b = x.querySelector("button"); return `${x.dataset.modelPickerProvider}: ${b?.getAttribute("aria-label")}${b?.disabled || b?.getAttribute("aria-disabled") === "true" ? " [disabled]" : ""}`; }));
  const tips = () => page.locator('[data-slot="tooltip-popup"], [role="tooltip"]').filter({ visible: true }).allInnerTexts();
  const look = async (when) => {
    await openPicker(); out(`${L} ${when} RAIL ${JSON.stringify(await rail())}`);
    await page.locator('[data-model-picker-provider="e2e"]').hover(); await sleep(1200); out(`${L} ${when} tooltip on E2E ${JSON.stringify(await tips())}`); await D.shot(page, `${when}-e2e`);
    const two = page.locator('[data-model-picker-provider="claude_two"] button'); if (await two.count() && await two.isEnabled()) { await two.click(); await sleep(900); const row = content.getByRole("option").first(); out(`${L} ${when} Claude Two rows ${JSON.stringify((await content.getByRole("option").allInnerTexts()).slice(0, 3))} disabled ${await row.getAttribute("aria-disabled")}`); await row.hover({ force: true }); await sleep(1200); out(`${L} ${when} tooltip on a Claude Two model ${JSON.stringify(await tips())}`); await D.shot(page, `${when}-two`); } else out(`${L} ${when} Claude Two cannot be opened in the rail`);
  };
  try {
    let id; await D.part(page, "start", async () => { for (let i = 0; i < 20 && !id; i++) { const r = D.deskCli(home, ["thread", "start", "--json", "--provider", "claudeAgent", "--model", "claude-haiku-5-5", "--worktree", "main", "--title", "Setup case", shop, "Fix the login form"]); id = r.stdout?.match(/"threadId":\s*"([^"]+)/)?.[1]; if (!id) { if (i % 5 === 4) out(`${L} start ${r.stdout}${r.stderr}`.slice(0, 700)); await sleep(1500); } } });
    const t0 = Date.now(); await a.go(`#/${a.environmentId}/${id}`); await sleep(1500);
    await D.part(page, "during", async () => { out(`${L} during, ${Date.now() - t0} ms, screen ${await K.tail(page, 260)}`); await look("during"); out(`${L} during, requests so far ${api.reqs.length}`); });
    await D.part(page, "after", async () => { await D.until(() => api.reqs.length > 0, 120_000, "first request"); await sleep(3500); out(`${L} after, picker left open ${await content.count()}, rail ${JSON.stringify(await content.count() ? await rail() : [])}`); await page.keyboard.press("Escape"); await sleep(500); await look("after"); });
    await D.part(page, "switch", async () => { await openPicker(); await page.locator('[data-model-picker-provider="e2e"] button').click(); await sleep(800); await content.getByRole("option").filter({ hasText: "reply-1" }).first().click(); await sleep(1200); await page.keyboard.press("Escape"); await sleep(500); await K.say(page, "Answer from the other agent"); await sleep(12_000); out(`${L} SWITCH ${await K.tail(page, 420)}`); await D.shot(page, "switched"); });
    await D.part(page, "neighbor", async () => { const n = await K.start(home, shop, "A plain thread"); await a.go(`#/${a.environmentId}/${n}`); await sleep(6000); await openPicker(); out(`${L} NEIGHBOR thread without a worktree ${JSON.stringify(await rail())}`); await page.keyboard.press("Escape"); });
    if (L === "head") await D.part(page, "languages", async () => {
      const n = JSON.parse(K.must(home, ["thread", "start", "--json", "--provider", "claudeAgent", "--model", "claude-haiku-5-5", "--worktree", "main", "--title", "Language case", shop, "Fix the signup form"])).threadId; const t = Date.now();
      for (const language of ["de", "es", "fr", "ja", "ko", "pl", "pt-BR", "ru", "sv", "zh"]) { await D.client(page, { language }); await page.reload(); await sleep(2500); await a.go(`#/${a.environmentId}/${n}`); await picker().waitFor({ timeout: 10_000 }); await openPicker(); await page.locator('[data-model-picker-provider="e2e"]').hover(); await sleep(1100); const b = await content.boundingBox(), v = page.viewportSize() ?? { width: 1440, height: 900 }; out(`${L} LANG ${language} at ${Date.now() - t} ms ${JSON.stringify(await tips())}`); const x = Math.max(0, b.x - 330), y = Math.max(0, b.y - 20); await D.png(`${L}-lang-${language}`, await page.screenshot({ clip: { x, y, width: Math.min(v.width - x, 760), height: Math.min(v.height - y, 260) } })); await page.keyboard.press("Escape"); }
    });
  } finally { await a.close(); api.close(); }
}, 1_500_000);
