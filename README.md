# FunGame · Steam 桌面客户端

Electron 桌面壳（Windows / macOS / Linux / Steam Deck），内置本地静态服务与 Rust/Wasm 确定性内核，开箱支持 **20 关纯离线畅玩（`steam_experience_v1`）**，并可无缝切换在线账号同步与 Steamworks 集成。

## 运行模式

- **离线优先（默认 Steam 上架模式）**：内置 `web-dist/` + `wasm/fungame_core.wasm` + `offline/steam-experience.json`，启动即进入零延迟 20 关本地畅玩界面（满足 Valve 审核「无网络亦可直接游玩」要求），界面右上角可随时切换在线账号同步。
- **在线模式**：可通过命令行 `--online` 或环境变量 `FUNGAME_STEAM_START_MODE=online` 直接进入登录页；`/api/*` 自动反代至 `<userData>/config.json` 中配置的远端服务地址（默认 `https://fungame.farfarfun.com`）。
- **快捷键与 Steam Deck**：支持 `F11` 全屏切换，检测到 `SteamDeck=1` 自动全屏运行（1280×800）。

## 开发与测试

```bash
npm install
npm test
npm run dist:steam-win
```

## Steam 上架清单（Steamworks / SteamPipe）

1. **Steamworks 应用与 Depot 配置**
   - 在 [Steamworks Partner](https://partner.steamgames.com/) 申请正式 `AppID` 与 Windows / macOS / Linux 三个 `DepotID`。
   - 将 `steam/app_build.vdf` 及 `steam/depot_build_{win,mac,linux}.vdf` 中的占位 `480 / 481 / 482 / 483` 替换为正式 ID。
   - 在 Steamworks `Installation -> General Installation` 中设置各平台启动项：
     - Windows: `FunGame.exe`
     - macOS: `FunGame.app`
     - Linux: `fungame`
2. **SteamPipe 上传构建**
   ```bash
   # 将 GitHub Release 中的 win-x64 / mac / linux-x64 包解压到 dist/ 下对应目录后执行：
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
