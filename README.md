# FunGame · Steam 桌面客户端

Electron 桌面壳（Windows / macOS / Linux / Steam Deck），提供 **Cloud（UI 云端 + API 云端）**、**Bundled（UI 打包 + API 云端）** 与 **Offline（完全离线版）** 三种官方发行形态，支持 Steamworks 集成与 20 关离线体验包（`steam_experience_v1`）。

## 三种运行 / 发行模式

| 模式 | 环境变量 / 打包配置 | 打包产物 | 行为说明 |
| --- | --- | --- | --- |
| **Cloud（UI 云端 + API 云端）** | `FUNGAME_SHELL_VARIANT=cloud` 或启动参数 `--cloud` | `fungame-steam-cloud-*`（`appId: com.farfarfun.fungame`，`FunGame`，不含 `web-dist/`） | 轻量 Electron 壳，跳过本地协议拦截，直接加载 `<userData>/config.json` 中配置的云端地址（默认 `https://fungame.farfarfun.com/`），前端 UI 与 API 均实时走云端。 |
| **Bundled（UI 打包 + API 云端）** | `FUNGAME_SHELL_VARIANT=bundled` 或内置 `shell-variant.json`（存在 `web-dist/index.html` 时默认启用） | `fungame-steam-bundled-*`（`appId: com.farfarfun.fungame.bundled`，`FunGame`，内置 `web-dist/` + Wasm + 离线关卡包 + `shell-variant.json`） | 直接在真实云端源（`https://fungame.farfarfun.com/`）上运行，通过 Electron `session.defaultSession.protocol.handle` 将同源 `GET`/`HEAD` 静态 UI / JS / CSS / Wasm / `/offline/*` / SPA 路由毫秒级从本地 `web-dist/` 返回；所有 `/api/*`、非 `GET`/`HEAD` 请求及跨源请求（如 Casdoor `https://id.farfarfun.com`）通过 `session.defaultSession.fetch(..., { bypassCustomProtocolHandlers: true })` 原生透传，完整保留 HttpOnly Cookie 与 OIDC 登录体验。 |
| **Offline（完全离线版）** | `FUNGAME_SHELL_VARIANT=offline` 或内置 `shell-variant.json`（`{"variant":"offline"}`） | `fungame-steam-offline-*`（`appId: com.farfarfun.fungame.offline`，`FunGame Offline`，内置 `web-dist/` + Wasm + 完整离线活动包 + `shell-variant.json`） | 零云端 API 依赖，双击直进 `${origin}/offline` 离线活动页；渲染 HTML 时自动同步注入 `window.__FUNGAME_OFFLINE__ = true`（自动隐藏在线登录入口），并拦截所有 `/api/*`、非 `GET`/`HEAD` 与跨源请求直接返回 `503`（零外部网络流量）。 |

- **模式优先级**：显式环境变量 / CLI（`--cloud` / `--bundled` / `FUNGAME_SHELL_VARIANT`） → 打包内置 `shell-variant.json`（或 `web-dist/.shell-variant`） → 存在 `web-dist/index.html` 默认 `bundled`，否则 `cloud`。
- **Bundled 离线直达**：在 `bundled` 模式下传入 `--offline` 或 `FUNGAME_STEAM_START_MODE=offline`，可直达 `${origin}/offline` 且仍保留按需在线登录能力。
- **渲染层识别**：`window.fungameSteam.shellVariant` 暴露 `"cloud" | "bundled" | "offline"`，`window.fungameSteam.offlineOnly` 暴露是否为纯离线版。
- **快捷键与 Steam Deck**：支持 `F11` 全屏切换，检测到 `SteamDeck=1` 自动全屏运行（1280×800）。

## 开发、测试与打包

```bash
npm install
npm test

# 1. 本地运行 Cloud 模式（强制加载云端 UI）
FUNGAME_SHELL_VARIANT=cloud npm start
# 或：npx electron . --cloud

# 2. 本地运行 Bundled 模式（先同步 web-dist/ + Wasm + 离线包）
npm run bundle:web
FUNGAME_SHELL_VARIANT=bundled npm start
# Bundled 离线直达：npx electron . --offline

# 3. 本地运行 Offline 完全离线版（零云端 API 请求，直进 /offline）
npm run bundle:web
FUNGAME_SHELL_VARIANT=offline npm start

# 4. 打包三个发行变体
node scripts/write-variant.mjs cloud   && FUNGAME_SHELL_VARIANT=cloud   npm run dist
npm run bundle:web
node scripts/write-variant.mjs bundled && FUNGAME_SHELL_VARIANT=bundled npm run dist
node scripts/write-variant.mjs offline && FUNGAME_SHELL_VARIANT=offline npm run dist
```

## Steam 上架清单（Steamworks / SteamPipe）

1. **Steamworks 应用与 Depot 配置**
   - 在 [Steamworks Partner](https://partner.steamgames.com/) 申请正式 `AppID` 与 Windows / macOS / Linux 三个 `DepotID`。
   - 将 `steam/app_build.vdf` 及 `steam/depot_build_{win,mac,linux}.vdf` 中的占位 `480 / 481 / 482 / 483` 替换为正式 ID。
   - 在 Steamworks `Installation -> General Installation` 中设置各平台启动项：
     - Windows: `FunGame.exe`（离线版为 `FunGame Offline.exe`）
     - macOS: `FunGame.app`（离线版为 `FunGame Offline.app`）
     - Linux: `fungame`
2. **SteamPipe 上传构建**
   ```bash
   # 将 GitHub Release 中的 bundled 或 offline 变体（win-x64 / mac / linux-x64）解压到 dist/ 下对应目录后执行：
   steamcmd +login <steam_builder_account> +run_app_build "$(pwd)/steam/app_build.vdf" +quit
   ```
3. **商店视觉素材（基于 `build/icon.png` 新版 FarFarFun 微笑 F + 手柄 Logo）**
   - Header Capsule: `920×430`
   - Small Capsule: `462×174`
   - Main Capsule: `1232×706`
   - Vertical Capsule: `748×896`
   - Library Capsule (`600×900`) / Library Hero (`3840×1240`) / Library Logo (`1280×720`)
4. **Steamworks 功能对齐**
   - **Steam Cloud**：开启自动云存档，同步 Chromium `Local Storage` 目录（Windows `%APPDATA%/FunGame/Local Storage`，Linux `~/.config/FunGame/Local Storage`），即可跨设备同步离线 20 关进度。
   - **DLC 与成就**：`src/steam.js` 与 `src/preload.cjs` 已桥接 `getAuthTicket`、`isDlcInstalled`、`openStoreDlc`、`activateAchievement`；上架前在 `apps/fungame-api` 配置活动与正式 DLC AppID 映射即可。
   - **Valve 审核自查**：离线启动不报错、无外链第三方支付入口、支持窗口/全屏切换与键鼠流畅操作。

## 签名与公证

- CI 通过 GitHub Secrets 读取 `STEAM_CSC_LINK`、`STEAM_CSC_KEY_PASSWORD`、`APPLE_ID`、`APPLE_APP_SPECIFIC_PASSWORD`、`APPLE_TEAM_ID`。
- 未配置签名密钥时自动跳过签名（macOS 走 ad-hoc 签名），便于测试包快速验证。
