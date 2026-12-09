import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const VALID_VARIANTS = new Set(["cloud", "bundled", "offline"]);
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outFile = path.join(rootDir, "shell-variant.json");
const variant = String(process.argv[2] || process.env.FUNGAME_SHELL_VARIANT || "")
  .trim()
  .toLowerCase();

if (!VALID_VARIANTS.has(variant)) {
  console.error(`Usage: node scripts/write-variant.mjs <cloud|bundled|offline> (got: "${variant}")`);
  process.exit(1);
}

if (variant === "cloud") {
  fs.rmSync(outFile, { force: true });
  console.log(`Removed ${outFile} for cloud variant`);
} else {
  fs.writeFileSync(outFile, `${JSON.stringify({ variant }, null, 2)}\n`, "utf8");
  console.log(`Wrote ${outFile} (${variant})`);
}
