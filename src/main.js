import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { app, BrowserWindow, shell, dialog, ipcMain } from "electron";
import { loadServerConfig } from "./config.js";
import { startLocalBundleServer } from "./localServer.js";
import { installNavigationGuards } from "./navigation.js";
import { initSteamRuntime } from "./steam.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BUNDLED_WEB_DIST = path.resolve(__dirname, "../web-dist");
const WINDOW_ICON = path.resolve(__dirname, "../build/icon.png");

function isSteamDeckEnvironment() {
  return process.env.SteamDeck === "1" || process.env.STEAM_DECK === "1";
}

function errorPage(url, file, message) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  return "data:text/html;charset=utf-8," + encodeURIComponent(
    `<meta charset="utf-8"><body style="font:15px sans-serif;padding:48px;background:#fffaf3;color:#24122e"><h2>无法连接服务</h2>` +
    `<p>${esc(url)}</p><p>${esc(message)}</p><p>服务地址可在配置文件中修改:<code>${esc(file)}</code>(改完重启)</p>` +
    `<p><a href="${esc(url)}">重试</a></p>`,
  );
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let win = null;
  let localServer = null;

  app.on("second-instance", () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.on("before-quit", () => {
    if (localServer) {
      void localServer.close();
      localServer = null;
    }
  });

  app.whenReady().then(async () => {
    let cfg;
    try {
      cfg = loadServerConfig(app.getPath("userData"));
    } catch (err) {
      dialog.showErrorBox("FunGame 配置错误", String(err.message));
      app.exit(1);
      return;
    }

    const steamRuntime = await initSteamRuntime({
      openExternal: (u) => shell.openExternal(u),
    });

    ipcMain.on("steam:info-sync", (event) => {
      event.returnValue = {
        isSteamRuntime: steamRuntime.isSteamRuntime,
        appId: steamRuntime.appId,
      };
    });
    ipcMain.handle("steam:auth-ticket", (_e, identity) => steamRuntime.getAuthTicket(identity));
    ipcMain.handle("steam:dlc-installed", (_e, dlcAppId) => steamRuntime.isDlcInstalled(dlcAppId));
    ipcMain.handle("steam:open-store-dlc", (_e, dlcAppId) => steamRuntime.openStoreDlc(dlcAppId));
    ipcMain.handle("steam:achievement", (_e, name) => steamRuntime.activateAchievement(name));

    let loadUrl = cfg.url;
    let allowedOrigin = cfg.origin;
    const hasBundledIndex = fs.existsSync(path.join(BUNDLED_WEB_DIST, "index.html"));
    const hasOfflineBundle = fs.existsSync(path.join(BUNDLED_WEB_DIST, "offline", "steam-experience.json"));
    if (hasBundledIndex) {
      // Steam / standalone package mode: serve bundled web code locally and proxy `/api` to `fungame-api`.
      const apiBaseUrl = `${cfg.origin}/api`;
      localServer = await startLocalBundleServer({ distDir: BUNDLED_WEB_DIST, apiBaseUrl });
      // Default to zero-latency offline Steam Showcase on launch so Steam review & offline play work out of the box;
      // players can switch to online account sync anytime inside the app (or set FUNGAME_STEAM_START_MODE=online).
      const startOnline = process.env.FUNGAME_STEAM_START_MODE === "online" || process.argv.includes("--online");
      loadUrl = hasOfflineBundle && !startOnline ? `${localServer.url}offline` : localServer.url;
      allowedOrigin = localServer.origin;
    }

    const onSteamDeck = isSteamDeckEnvironment();
    win = new BrowserWindow({
      title: "FunGame",
      width: 1280,
      height: 800,
      minWidth: 960,
      minHeight: 640,
      fullscreen: onSteamDeck,
      autoHideMenuBar: true,
      backgroundColor: "#fffaf3",
      ...(fs.existsSync(WINDOW_ICON) ? { icon: WINDOW_ICON } : {}),
      webPreferences: {
        preload: path.join(__dirname, "preload.cjs"),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
      },
    });
    win.setMenuBarVisibility(false);

    // F11 toggles fullscreen cleanly on Windows/Linux/Steam Deck
    win.webContents.on("before-input-event", (event, input) => {
      if (input.type === "keyDown" && input.key === "F11") {
        win.setFullScreen(!win.isFullScreen());
        event.preventDefault();
      }
    });

    installNavigationGuards(win.webContents, {
      origin: allowedOrigin,
      openExternal: (u) => shell.openExternal(u),
    });
    win.webContents.on("did-fail-load", (_e, code, desc, failedUrl, isMainFrame) => {
      if (isMainFrame && code !== -3 && !failedUrl.startsWith("data:")) {
        win.loadURL(errorPage(loadUrl, cfg.file, desc));
      }
    });
    win.loadURL(loadUrl);
  });

  app.on("window-all-closed", () => app.quit());
}
