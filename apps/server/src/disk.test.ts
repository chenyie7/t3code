// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { out, sleep, startServer, cli } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts";
const L = K.LABEL;
it("undo points on a disk that fills up", async () => {
  D.os(); const root = K.tmp("disk"), home = P.join(root, "home"), vhd = P.join(root, "d.vhdx"), f = P.join(root, "dp.txt");
  const dp = (...l) => { FS.writeFileSync(f, l.join("\r\n") + "\r\n"); const r = CP.spawnSync("diskpart", ["/s", f], { encoding: "utf8" }); if (r.status) throw new Error(`diskpart ${r.stdout}`); };
  dp(`create vdisk file="${vhd}" maximum=900 type=expandable`, `select vdisk file="${vhd}"`, "attach vdisk", "create partition primary", "format fs=ntfs quick", "assign letter=V");
  let s; const say = (t) => out(`${L} disk ${t}`), shop = "V:\\shop", filler = "V:\\filler.bin", free = () => { const x = FS.statfsSync("V:\\"); return x.bavail * x.bsize; };
  try {
    K.repo(shop, { "notes.txt": "0\n", ".gitignore": "nothing\n" }); K.git(shop, "config", "gc.auto", "0"); out(`git ${K.git(shop, "--version")}, volume free ${Math.round(free() / 1048576)} MiB`);
    for (const [d, n] of [["many", 20000], ["zgen", 20]]) { FS.mkdirSync(P.join(shop, d)); for (let i = 0; i < n; i++) FS.writeFileSync(P.join(shop, d, `f${String(i).padStart(5, "0")}.txt`), "x\n"); }
    FS.mkdirSync(P.join(home, "userdata"), { recursive: true }); FS.writeFileSync(P.join(home, "userdata", "settings.json"), JSON.stringify({ providerInstances: D.acp() })); s = await startServer(home);
    const refs = () => K.git(shop, "for-each-ref", "--format=%(refname) %(objectname)", "refs/t3").split("\n").filter(Boolean); let id, n = 0;
    const turn = async (max) => { n++; FS.writeFileSync(P.join(shop, "notes.txt"), `${n}\n`); };
    const send = async (max) => { const before = new Set(refs()); if (!id) { const p = await cli(home, ["project", "add", shop]); if (p.code) throw new Error(p.stdout + p.stderr); for (let i = 0; i < 25 && !id; i++) { const r = await cli(home, ["thread", "start", shop, "go", "--title", "disk", "--provider", "e2e", "--model", "reply-1", "--json"]); if (r.code === 0) id = JSON.parse(r.stdout).threadId; else await sleep(1000); } } else { const r = await cli(home, ["thread", "send", id, `turn ${n}`]); if (r.code) throw new Error(r.stdout + r.stderr); }
      const hit = () => refs().filter((r) => !before.has(r) && CP.spawnSync("git", ["show", `${r.split(" ")[1]}:notes.txt`], { cwd: shop, encoding: "utf8" }).stdout.trim() === String(n));
      const got = await K.until(() => { const h = hit(); return h.length ? h : null; }, max); if (!got) return null; await sleep(1500); return hit().map((r) => K.git(shop, "ls-tree", "-r", "--name-only", r.split(" ")[1]).split("\n").filter((x) => x.startsWith("zgen/")).length); };
    await turn(); say(`first turn: files of zgen in the undo point ${JSON.stringify(await send(60_000))}`); await turn(); await send(40_000);
    say(`listing ${(CP.spawnSync("git", ["diff-tree", "-r", "-z", "--raw", "--no-abbrev", refs()[0].split(" ")[1], "HEAD"], { cwd: shop, maxBuffer: 1 << 28 }).stdout.length / 1024).toFixed(0)} KiB`);
    for (const kib of [500, 1500, 2500, 3000, 3500, 4000, 5000, 6000, 9000]) {
      FS.writeFileSync(P.join(shop, ".gitignore"), "nothing\n"); await turn(); const base = await send(40_000);
      FS.writeFileSync(P.join(shop, ".gitignore"), "zgen/\n"); await turn(); const size = free() - kib * 1024, fd = FS.openSync(filler, "w"); try { const b = Buffer.alloc(1 << 20); for (let left = size; left > 0; left -= b.length) FS.writeSync(fd, b, 0, Math.min(left, b.length)); } catch (e) { say(`filling: ${e.code}`); } FS.closeSync(fd); const left = Math.round(free() / 1024);
      const got = await send(25_000); FS.rmSync(filler); say(`free ${left} KiB: ${got === null ? "no undo point" : `undo point, now ignored files in it ${JSON.stringify(got)} (0 is right)`}; turn before with free space: ${JSON.stringify(base)} (20 is right)`);
    }
    FS.writeFileSync(P.join(shop, ".gitignore"), "zgen/\n"); await turn(); say(`last turn with free space: ${JSON.stringify(await send(40_000))} (0 is right)`); say(`leftover ${JSON.stringify(FS.readdirSync(P.join(shop, ".git")).filter((x) => /diff|t3-|tmp|lock/.test(x)))}`); say(`warnings ${JSON.stringify(s.text().split("\n").filter((l) => /space|ENOSPC|checkpoint.*fail/i.test(l)).slice(0, 3).map((l) => l.slice(0, 240)))}`);
  } catch (e) { say(`STOPPED ${String(e.stack ?? e).slice(0, 1200)}`); if (s) say(s.text().slice(-900)); } finally { await s?.stop(); try { dp(`select vdisk file="${vhd}"`, "detach vdisk"); } catch (e) { say(String(e).slice(0, 200)); } }
}, 1_500_000);
