import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const desktopRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const defaultSource = path.resolve(desktopRoot, "../../apps/fungame-web/dist");
const sourceDir = path.resolve(process.env.FUNGAME_WEB_DIST || defaultSource);
const targetDir = path.join(desktopRoot, "web-dist");

if (!fs.existsSync(path.join(sourceDir, "index.html"))) {
  console.error(`Missing built web dist at ${sourceDir}. Run "pnpm --dir apps/fungame-web build" first.`);
  process.exit(1);
}

fs.rmSync(targetDir, { recursive: true, force: true });
fs.cpSync(sourceDir, targetDir, { recursive: true });
console.log(`Bundled web dist into ${targetDir}`);
