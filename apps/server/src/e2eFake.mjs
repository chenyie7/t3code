// Preload: stands in for openrouter.ai's speech api only. Streams real speech from FAKE_VOICE_PCM (24 kHz mono) at FAKE_VOICE_PACE x real time.
import fs from "node:fs"; const real = globalThis.fetch; const src = process.env.FAKE_VOICE_PCM && fs.existsSync(process.env.FAKE_VOICE_PCM) ? fs.readFileSync(process.env.FAKE_VOICE_PCM) : (() => { const b = Buffer.alloc(24000 * 2 * 4); for (let i = 0; i < b.length / 2; i++) b.writeInt16LE(Math.round(9000 * Math.sin((i / 24000) * 2 * Math.PI * 180) * Math.abs(Math.sin((i / 24000) * Math.PI * 3))), i * 2); return b; })();
const pace = +(process.env.FAKE_VOICE_PACE ?? 2);
globalThis.fetch = async (input, init) => {
  const url = String(input?.url ?? input); if (!url.startsWith("https://openrouter.ai/")) return real(input, init);
  if (url.includes("/models")) return Response.json({ data: [{ id: "e2e/voice", name: "E2E voice", supported_voices: ["one"] }] });
  const raw = init?.body ?? (input?.text ? await input.clone().text() : "{}"); const text = JSON.parse(typeof raw === "string" ? raw : Buffer.from(raw).toString()).input ?? ""; let left = Math.round((text.length / 15) * 24000) * 2, at = 0, timer; const signal = init?.signal ?? input?.signal;
  const body = new ReadableStream({ start(c) { const step = () => { if (!left) { c.close(); return; } let n = Math.min(left, 24000), out = []; left -= n; while (n) { const k = Math.min(n, src.length - at); out.push(src.subarray(at, at + k)); n -= k; at = (at + k) % src.length; } c.enqueue(new Uint8Array(Buffer.concat(out))); timer = setTimeout(step, 500 / pace); }; step(); signal?.addEventListener("abort", () => { clearTimeout(timer); try { c.error(signal.reason); } catch {} }); }, cancel() { clearTimeout(timer); } });
  return new Response(body, { status: 200, headers: { "content-type": "audio/pcm;rate=24000;channels=1" } });
};
