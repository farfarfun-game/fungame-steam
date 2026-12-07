import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const desktopRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const monorepoRoot = path.resolve(desktopRoot, "../..");
const defaultSource = path.resolve(desktopRoot, "../fungame-web/dist");
const sourceDir = path.resolve(process.env.FUNGAME_WEB_DIST || defaultSource);
const targetDir = path.join(desktopRoot, "web-dist");

if (!fs.existsSync(path.join(sourceDir, "index.html"))) {
  console.error(`Missing built web dist at ${sourceDir}. Run "pnpm --dir clients/fungame-web build" first.`);
  process.exit(1);
}

fs.rmSync(targetDir, { recursive: true, force: true });
fs.cpSync(sourceDir, targetDir, { recursive: true });

// Ensure Rust/Wasm core is present inside web-dist/wasm/fungame_core.wasm
const wasmDst = path.join(targetDir, "wasm", "fungame_core.wasm");
if (!fs.existsSync(wasmDst)) {
  const wasmSrc = path.join(monorepoRoot, "packages/fungame-game-core/dist/fungame_core.wasm");
  if (fs.existsSync(wasmSrc)) {
    fs.mkdirSync(path.dirname(wasmDst), { recursive: true });
    fs.copyFileSync(wasmSrc, wasmDst);
  }
}

// Ensure Steam offline experience activity bundle is present inside web-dist/offline/
const offlineDir = path.join(targetDir, "offline");
if (!fs.existsSync(path.join(offlineDir, "steam-experience.json"))) {
  const exportScript = path.join(monorepoRoot, "apps/fungame-api/scripts/export_offline_bundles.py");
  if (fs.existsSync(exportScript)) {
    const pyBin =
      process.env.PYTHON_BIN ||
      (fs.existsSync("/home/bingtao/opt/py312/bin/python3")
        ? "/home/bingtao/opt/py312/bin/python3"
        : "python3");
    execFileSync(pyBin, [exportScript, "--out", offlineDir], {
      cwd: monorepoRoot,
      stdio: "inherit",
    });
  }
}

console.log(`Bundled web dist + Wasm + offline Steam experience into ${targetDir}`);
