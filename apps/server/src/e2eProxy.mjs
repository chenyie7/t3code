// proxy(backendPort, listenPort, logFile): passes everything through, logs voice requests, can delay or lose them.
import http from "node:http"; import net from "node:net"; import fs from "node:fs";
export function proxy(backend, port, logFile) {
  const s = { delay: 0, late: 0, all: false, lose: [], hold: [], log: [], names: new Map(), n: 0 };
  const say = (o) => { const e = { t: Date.now(), ...o }; s.log.push(e); if (logFile) fs.appendFileSync(logFile, JSON.stringify(e) + "\n"); };
  const wait = (ms) => new Promise((r) => (ms ? setTimeout(r, ms) : r()));
  const name = (tok) => { if (!tok) return "?"; if (!s.names.has(tok)) s.names.set(tok, `r${s.names.size + 1}`); return s.names.get(tok); };
  const srv = http.createServer(async (q, r) => {
    const u = new URL(q.url, "http://x"); const kind = /synthesis\/\w+\/stream$/.test(u.pathname) ? "start" : /synthesis\/timings$/.test(u.pathname) ? "timings" : /synthesis\/audio$/.test(u.pathname) ? (q.method === "GET" ? "audio" : "cancel") : null;
    const body = kind === "timings" || kind === "start" ? await new Promise((d) => { const b = []; q.on("data", (x) => b.push(x)).on("end", () => d(Buffer.concat(b))); }) : null;
    let j = {}; try { j = JSON.parse(body); } catch {}
    const id = kind && q.method !== "OPTIONS" ? ++s.n : 0, who = kind === "timings" ? name(j.token) : kind === "audio" || kind === "cancel" ? name(u.searchParams.get("token")) : undefined;
    const slow = kind && (s.all || kind === "timings") ? s.delay : 0;
    if (id) say({ ev: "open", id, kind, who, ...(kind === "timings" ? { after: j.after, lv: j.levelsAfter } : {}), ...(kind === "start" ? { model: j.model, chars: j.text?.length, from: j.from } : {}), ...(q.headers.range ? { range: q.headers.range } : {}), ...(u.searchParams.get("at") ? { at: u.searchParams.get("at") } : {}) });
    if (id && kind === "timings" && s.lose.includes(who)) { s.lose = s.lose.filter((x) => x !== who); say({ ev: "lost", id, kind, who }); r.writeHead(502); r.end("bad gateway"); return; }
    await wait(slow); if (r.destroyed) { if (id) say({ ev: "gone-before-send", id, kind, who }); return; }
    if (id) say({ ev: "sent", id, kind, who });
    const h = { ...q.headers }; const up = http.request({ host: "127.0.0.1", port: backend, method: q.method, path: q.url, headers: h }, async (a) => {
      let bytes = 0; await wait(slow); if (kind === "start" && id) { const b = []; for await (const c of a) b.push(c); const t = Buffer.concat(b); let tok; try { tok = JSON.parse(t).token; } catch {} say({ ev: "started", id, kind, who: name(tok), status: a.statusCode }); r.writeHead(a.statusCode, a.headers); r.end(t); return; }
      if (r.destroyed && !s.late) { a.destroy(); return; } r.writeHead(a.statusCode, a.headers); a.on("data", (c) => (bytes += c.length)); a.pipe(r); r.on("close", () => { if (s.late) { a.unpipe(r); a.resume(); } });
      let over = false; const end = (how) => { if (over || !id) return; over = true; say({ ev: "end", how, id, kind, who, status: a.statusCode, bytes }); };
      a.on("end", () => end("complete")); a.on("error", () => end("server-cut")); a.on("close", () => { end(a.complete ? "complete" : "server-cut"); if (!a.complete) r.destroy(); });
    });
    up.on("error", () => { if (!r.headersSent) r.writeHead(502); r.end(); });
    r.on("close", () => { if (!r.writableFinished) { const gone = () => { if (id) say({ ev: "client-closed", id, kind, who }); up.destroy(); }; if (kind && s.late) { if (id) say({ ev: "client-left", id, kind, who }); setTimeout(gone, s.late); } else gone(); } });
    body ? up.end(body) : q.pipe(up);
  });
  srv.on("upgrade", (q, c, head) => { const b = net.connect(backend, "127.0.0.1", () => { b.write(`${q.method} ${q.url} HTTP/1.1\r\n${Array.from({ length: q.rawHeaders.length / 2 }, (_, i) => `${q.rawHeaders[2 * i]}: ${q.rawHeaders[2 * i + 1]}`).join("\r\n")}\r\n\r\n`); b.write(head); b.pipe(c); c.pipe(b); }); b.on("error", () => c.destroy()); c.on("error", () => b.destroy()); });
  srv.requestTimeout = 0; srv.listen(port, "0.0.0.0"); s.say = say; s.close = () => { srv.closeAllConnections(); srv.close(); };
  s.reset = () => { s.log = []; s.names = new Map(); s.lose = []; s.delay = 0; s.all = false; };
  // longest time a reading had no timings request at the server while it was still being made
  return s;
}
