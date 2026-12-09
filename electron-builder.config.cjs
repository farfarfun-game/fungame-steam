// 签名策略:读不到签名身份时自动跳过(不报错),CI 无密钥也能出未签名包。
// - CI/正式:设置 CSC_LINK + CSC_KEY_PASSWORD(或 CSC_NAME),macOS 公证另设 APPLE_ID 等(见 README)。
// - 本地:无身份 => 不走 electron-builder 签名,afterPack 对 .app 做 ad-hoc 签名(codesign -s -),不公证。
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const hasIdentity = Boolean(process.env.CSC_LINK || process.env.CSC_NAME);
const rawVariant = String(process.env.FUNGAME_SHELL_VARIANT || "").trim().toLowerCase();
const hasBundledWeb = fs.existsSync(path.join(__dirname, "web-dist", "index.html"));
const variant =
  rawVariant === "cloud" || rawVariant === "bundled" || rawVariant === "offline"
    ? rawVariant
    : hasBundledWeb
      ? "bundled"
      : "cloud";
const includeBundledWeb = variant === "bundled" || variant === "offline";

const VARIANT_META = {
  cloud: {
    appId: "com.farfarfun.fungame",
    productName: "FunGame",
  },
  bundled: {
    appId: "com.farfarfun.fungame.bundled",
    productName: "FunGame",
  },
  offline: {
    appId: "com.farfarfun.fungame.offline",
    productName: "FunGame Offline",
  },
};

const { appId, productName } = VARIANT_META[variant];

module.exports = {
  appId,
  productName,
  directories: {
    buildResources: "build",
  },
  files: [
    "src/**",
    "build/icon.png",
    "package.json",
    ...(includeBundledWeb ? ["web-dist/**", "shell-variant.json"] : []),
  ],
  mac: {
    icon: "build/icon.icns",
    category: "public.app-category.games",
    target: ["dmg"],
    ...(hasIdentity
      ? { hardenedRuntime: true, gatekeeperAssess: false }
      : { identity: null }),
  },
  win: {
    icon: "build/icon.ico",
    target: [
      { target: "dir", arch: ["x64"] },
      { target: "nsis", arch: ["x64"] },
    ],
  },
  linux: {
    icon: "build/icon.png",
    target: ["deb"],
    category: "Game",
    maintainer: "farfarfun <noreply@farfarfun.com>",
  },
  afterPack: async (context) => {
    if (hasIdentity || context.electronPlatformName !== "darwin") return;
    const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
    try {
      execFileSync("codesign", ["--force", "--deep", "-s", "-", app], { stdio: "inherit" });
    } catch (e) {
      console.warn(`ad-hoc 签名跳过: ${e.message}`);
    }
  },
};
