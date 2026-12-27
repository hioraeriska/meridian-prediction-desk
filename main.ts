// Sandbox entrypoint: copy the bind receipt to the output directory.
// The live bot (bot.mjs) runs outside the sandbox; nothing else is scored.
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = join(here, "PREDICTED.json");
const bound = JSON.parse(readFileSync(source, "utf8"));
if (!bound || typeof bound.handle !== "string" || !bound.receipt || !bound.receipt.signature) {
  throw new Error("PREDICTED.json must carry a handle and a signed receipt");
}
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
mkdirSync(outDir, { recursive: true });
copyFileSync(source, join(outDir, "PREDICTED.json"));
console.log("PREDICTED.json copied for", bound.handle);
