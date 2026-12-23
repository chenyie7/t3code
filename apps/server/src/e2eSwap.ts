// @ts-nocheck -- throwaway e2e proof
import * as FS from "node:fs"; import * as P from "node:path"; import { out } from "./e2eSrv.ts"; import * as D from "./e2eDesk.ts";
/** Puts the source files this change touches back to `base`; the returned function restores the head. */
export function toBase(base) {
  D.sh("git", ["-c", "maintenance.auto=false", "fetch", "-q", "--depth=1", "origin", base]);
  const list = D.sh("git", ["diff", "--name-status", "--no-renames", base, "HEAD", "--", "apps", "packages"]).trim().split("\n").map((l) => l.split("\t")).filter(([, f]) => !/\/src\/(e2e[^/]*|[a-z0-9]+\.test\.ts)$/.test(f) && !/\.test\.tsx?$/.test(f)); const at = (f) => P.join(D.repo, f);
  for (const [s, f] of list) if (s === "A") FS.rmSync(at(f)); else D.sh("git", ["checkout", base, "--", f]);
  out(`base in place, ${list.length} files, left over: ${D.sh("git", ["diff", "--name-only", base, "--", "apps", "packages", ":!*.test.ts", ":!*.test.tsx", ":!*/e2e*"]).trim() || "none"}`);
  return () => { for (const [, f] of list.filter(([s]) => s !== "D")) D.sh("git", ["checkout", "HEAD", "--", f]); for (const [s, f] of list) if (s === "D") FS.rmSync(at(f), { force: true }); out(`head back: ${D.sh("git", ["status", "--porcelain", "--", "apps", "packages"]).trim() || "clean"}`); };
}
