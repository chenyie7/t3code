// the scripted agent; "fail" ends it at once, "slow" holds it 12 s before it answers anything
import fs from "node:fs"; const [, , ctl, slow, fail] = process.argv;
if (fs.existsSync(fail)) { console.error("held back for the check"); process.exit(1); }
if (fs.existsSync(slow)) await new Promise((r) => setTimeout(r, 12_000));
process.argv = [process.argv[0], process.argv[1], "", ctl]; await import("./e2eAgent.mjs");
