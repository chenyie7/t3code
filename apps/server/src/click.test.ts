// @ts-nocheck -- throwaway e2e proof
import * as FS from "node:fs"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts";
const L = K.LABEL;
it("going back in a workspace with a long listing, macOS desktop app", async () => {
  D.os(); D.build(L); const root = K.tmp("click"), shop = K.repo(P.join(root, "shop"), { "notes.txt": "0\n" }), api = await K.api(), a = await D.launch(root, { providerInstances: K.claudeSettings(await K.claudeExe()) }, api.env(root)), { page } = a;
  const refs = () => K.git(shop, "for-each-ref", "--format=%(refname) %(objectname)", "refs/t3").split("\n").filter(Boolean), notes = () => FS.readFileSync(P.join(shop, "notes.txt"), "utf8").trim(); let id;
  const turn = async (n) => { FS.writeFileSync(P.join(shop, "notes.txt"), `${n}\n`); if (n === 4) FS.writeFileSync(P.join(shop, "fourth.txt"), "made in turn 4\n"); const before = new Set(refs()); if (!id) id = await K.start(a.home, shop, "Turn 1", "claudeAgent", "claude-haiku-5-5", "--title", "Long listing"); else K.must(a.home, ["thread", "send", id, `Turn ${n}`]); const p = await K.until(() => refs().find((r) => { if (before.has(r)) return false; try { return K.git(shop, "show", `${r.split(" ")[1]}:notes.txt`) === String(n); } catch { return false; } }), 45_000); out(`${L} turn ${n}: undo point ${!!p}`); await sleep(1500); };
  try {
    await a.onboarded(); await K.size(a, 1280, 850); K.must(a.home, ["project", "add", shop]); await turn(1);
    const dir = P.join(shop, ...Array.from({ length: 3 }, (_, i) => `${i}`.padStart(2, "0") + "d".repeat(236))); FS.mkdirSync(dir, { recursive: true }); for (let i = 0; i < 21000; i++) FS.writeFileSync(P.join(dir, `f${i}.txt`), `${i}`); await turn(2); out(`${L} listing ${(D.sh("git", ["diff-tree", "-r", "-z", "--raw", "--no-abbrev", "HEAD", refs().at(-1).split(" ")[1]], { cwd: shop }).length / 2 ** 20).toFixed(1)} MiB`); await turn(3); await turn(4);
    await a.go(`#/${a.environmentId}/${id}`); await sleep(2500); await K.shot(page, "before"); const b = page.getByRole("button", { name: "Edit from here" }), n = await b.count(); out(`${L} Edit from here buttons ${n}, notes ${notes()}, fourth.txt ${FS.existsSync(P.join(shop, "fourth.txt"))}`);
    await page.getByText("Turn 4", { exact: true }).last().hover(); await sleep(400); await b.last().click(); await sleep(1000); await K.shot(page, "dialog"); await page.getByRole("button", { name: "Revert files too" }).click(); await K.until(() => notes() !== "4", 45_000, "files back"); await sleep(3000);
    out(`${L} after Revert files too: notes ${notes()}, fourth.txt ${FS.existsSync(P.join(shop, "fourth.txt"))}, long files ${FS.readdirSync(dir).length}, Turn 4 still in the thread ${await page.locator("[data-user-message-attribution], [data-message-role='user']").filter({ hasText: "Turn 4" }).count()}`); await K.shot(page, "after");
    FS.writeFileSync(P.join(shop, "notes.txt"), "5\n"); await turn(5);
  } catch (e) { out(`${L} STOPPED ${String(e.stack ?? e).slice(0, 900)}`); await K.shot(page, "stopped"); throw e; } finally { await a.close(); api.close(); }
}, 900_000);
