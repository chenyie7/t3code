// @ts-nocheck -- throwaway e2e proof
import * as CP from "node:child_process"; import * as FS from "node:fs"; import * as P from "node:path"; import { it } from "vite-plus/test";
import { freePort, out, sleep, startServer } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts"; import * as K from "./e2eKit.ts";
const L = K.LABEL;
it("link back on the macOS desktop app", async () => {
  D.os(); D.build(L); const root = K.tmp("link"), ca = P.join(root, "ca"); FS.mkdirSync(ca); for (const k of Object.keys(process.env)) if (/^GIT_/i.test(k)) delete process.env[k];
  const o = (...x) => { const r = CP.spawnSync("/usr/bin/openssl", x, { cwd: ca, encoding: "utf8" }); if (r.status) throw new Error(r.stderr); };
  FS.writeFileSync(P.join(ca, "ca.cnf"), "[req]\ndistinguished_name=dn\nx509_extensions=v3\nprompt=no\n[dn]\nCN=e2e throwaway\n[v3]\nbasicConstraints=critical,CA:true\nkeyUsage=critical,keyCertSign,cRLSign\n"); FS.writeFileSync(P.join(ca, "ext"), "subjectAltName=DNS:a.e2e.test,DNS:a2.e2e.test,DNS:b.e2e.test,DNS:c.e2e.test\nextendedKeyUsage=serverAuth\n");
  o("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "30", "-keyout", "ca.key", "-out", "ca.crt", "-config", "ca.cnf"); o("req", "-newkey", "rsa:2048", "-nodes", "-keyout", "leaf.key", "-out", "leaf.csr", "-subj", "/CN=a.e2e.test"); o("x509", "-req", "-in", "leaf.csr", "-CA", "ca.crt", "-CAkey", "ca.key", "-CAcreateserial", "-days", "30", "-extfile", "ext", "-out", "leaf.crt");
  D.sh("sudo", ["-n", "sh", "-c", "echo '127.0.0.1 a.e2e.test a2.e2e.test b.e2e.test c.e2e.test' >> /etc/hosts; dscacheutil -flushcache; killall -HUP mDNSResponder"]); process.env.NODE_EXTRA_CA_CERTS = P.join(ca, "ca.crt"); process.env.E2E_ARGS = "--ignore-certificate-errors"; // the window accepts the throwaway certificate, no keychain change
  const mk = async (n) => { const h = P.join(root, n, "home"); FS.mkdirSync(h, { recursive: true }); return { home: h, ...(await startServer(h, { T3CODE_ENVIRONMENT_LABEL: `machine ${n}` })) }; }; const b = await mk("b"), c = await mk("c");
  const ud = P.join(root, "a", "home", "userdata"); FS.mkdirSync(ud, { recursive: true }); FS.writeFileSync(P.join(ud, "desktop-settings.json"), JSON.stringify({ serverExposureMode: "network-accessible" }));
  const a = await D.launch(P.join(root, "a"), {}, { T3CODE_ENVIRONMENT_LABEL: "machine a" }), p = a.page; p.setDefaultTimeout(12_000); const ports = [await freePort(), await freePort(), await freePort(), await freePort()], aPort = new URL(a.state().origin).port;
  const front = CP.spawn(process.execPath, [P.join(import.meta.dirname, "e2eTls.mjs"), ca, `a:${ports[0]}:${aPort}`, `b:${ports[1]}:${b.port}`, `c:${ports[2]}:${c.port}`, `a2:${ports[3]}:${aPort}`], { stdio: "ignore" });
  const U = { a: `https://a.e2e.test:${ports[0]}`, b: `https://b.e2e.test:${ports[1]}`, c: `https://c.e2e.test:${ports[2]}`, a2: `https://a2.e2e.test:${ports[3]}` };
  const code = (home) => { const r = D.deskCli(home, ["pair"]); const t = /#token=([^\s\x1b]+)/.exec(r.stdout + r.stderr)?.[1]; if (!t) throw new Error(r.stdout + r.stderr); return decodeURIComponent(t); };
  const links = (home) => { const r = D.deskCli(home, ["environment", "list", "--json"]); const j = JSON.parse(r.stdout.slice(r.stdout.search(/[[{]/))); return (j.links ?? j).map((l) => `${l.label}@${(l.urls ?? [l.url]).map((u) => new URL(u).hostname).join("+")} ${l.status}`).join(", ") || "none"; };
  const clean = (home, id) => { const r = D.deskCli(home, ["environment", "unlink", id]); return `${r.status}`; };
  const Dl = () => p.getByRole("dialog").last(), text = async () => (await Dl().innerText()).replace(/\n+/g, " | ").replace(/Agents here can then.*?revoked\. \| /, "").slice(0, 620);
  const fresh = async () => { await p.reload(); await sleep(4500); await a.go("#/settings/connections"); await sleep(3500); };
  const open = async (from, to) => { await p.getByRole("button", { name: `Link machine ${from} to another machine` }).click(); await Dl().waitFor(); const pick = Dl().getByRole("combobox").first(); if (await pick.count()) { await pick.click(); await p.getByRole("option", { name: `machine ${to}` }).first().click(); await sleep(900); } };
  const send = async (n, addr, cd, before) => { if (addr) { await Dl().getByPlaceholder("https://box.example.ts.net").fill(addr); await Dl().getByPlaceholder(/Paste the code|From Sharing/).fill(cd); } await K.shot(p, `${n}-form`); await before?.(); await Dl().getByRole("button", { name: "Link", exact: true }).click(); await sleep(1600); await K.shot(p, `${n}-toast`); await sleep(3900); const toast = (await p.locator("[data-slot*=toast],[role=status],[role=alert]").allInnerTexts()).map((x) => x.replace(/\n+/g, " / ")).filter(Boolean).slice(-3); out(`${L} ${n}: dialog open ${(await p.getByRole("dialog").count()) > 0}, toasts ${JSON.stringify(toast).slice(0, 500)}`); await K.shot(p, `${n}-after`); out(`${L} ${n}: links on b: ${links(b.home)}; links on a: ${links(a.home)}`); if (await p.getByRole("dialog").count()) await Dl().getByRole("button", { name: "Cancel" }).click().catch(() => {}); };
  const T = async (n, f) => { await K.part(p, n, async () => { await fresh(); await f(); }); await p.keyboard.press("Escape"); await sleep(300); };
  try {
    await a.onboarded(); await K.size(a, 1440, 1000); out(`${L} a listens on ${a.state().origin} host ${a.state().host ?? ""}`);
    await K.part(p, "add", async () => { await a.go("#/settings/connections"); await p.getByRole("button", { name: "Add environment" }).first().click(); await Dl().getByPlaceholder("backend.example.com").fill(`${U.b}/pair#token=${encodeURIComponent(code(b.home))}`); await sleep(600); await Dl().getByRole("button", { name: "Add environment" }).click(); await sleep(8000); out(`${L} map ${(await K.text(p)).replace(/\n+/g, " / ").slice(0, 900)}`); await K.shot(p, "map"); });
    const id = a.environmentId;
    if (L === "head") {
      await T("new-c", async () => { await open("b", "a"); out(`${L} new-c dialog: ${await text()}`); await send("new-c", U.c, code(c.home)); });
      await T("new-a", async () => { await open("b", "a"); await send("new-a", U.a, code(a.home)); });
      await T("again-c", async () => { await open("b", "a"); out(`${L} again-c dialog: ${await text()}`); await send("again-c", U.c, code(c.home)); });
      await T("renew", async () => { await open("b", "a"); await send("renew", U.a, code(a.home)); });
      out(`${L} unlink a on b: ${clean(b.home, id)}`);
      await T("race", async () => { await open("b", "a"); const own = code(a.home), other = code(a.home); await send("race", U.a2, own, () => { const r = D.deskCli(b.home, ["environment", "link", U.a, "--pairing-code", other]); out(`${L} race: another client linked first: ${(r.stdout + r.stderr).trim().replace(/\(.*?\)/, "").slice(0, 160)}`); }); });
      out(`${L} unlink a on b: ${clean(b.home, id)}`);
    }
    await T("back", async () => { await open("a", "b"); out(`${L} a to b dialog: ${await text()}`); await send("forward", null, null); await fresh(); await p.getByRole("button", { name: /^Link from machine a to machine b/ }).first().click({ force: true }); await sleep(800); await K.shot(p, "edge"); await p.getByRole("button", { name: /^Link back/ }).click(); await Dl().waitFor(); await sleep(800); out(`${L} back dialog: ${await text()}; address field ${await Dl().getByPlaceholder("https://box.example.ts.net").count()}`); await (L === "head" ? send("back", U.a, code(a.home)) : send("back", null, null)); });
    await fresh(); await K.shot(p, "end");
  } catch (e) { out(`${L} STOPPED ${String(e.stack ?? e).slice(0, 1200)}`); try { await K.shot(p, "stopped"); } catch {} } finally { await a.close(); front.kill(); await b.stop(); await c.stop(); }
}, 1_500_000);
