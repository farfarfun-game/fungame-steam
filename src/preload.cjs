const { contextBridge, ipcRenderer } = require("electron");

const runtimeInfo = ipcRenderer.sendSync("steam:info-sync") || {
  isSteamRuntime: false,
  appId: null,
  shellVariant: "cloud",
  offlineOnly: false,
};

const shellVariant =
  runtimeInfo.shellVariant === "offline" || runtimeInfo.shellVariant === "bundled"
    ? runtimeInfo.shellVariant
    : "cloud";

contextBridge.exposeInMainWorld("fungameSteam", {
  isSteamRuntime: Boolean(runtimeInfo.isSteamRuntime),
  appId: runtimeInfo.appId ?? null,
  shellVariant,
  offlineOnly: Boolean(runtimeInfo.offlineOnly ?? shellVariant === "offline"),
  getAuthTicket: (identity) => ipcRenderer.invoke("steam:auth-ticket", identity),
  isDlcInstalled: (dlcAppId) => ipcRenderer.invoke("steam:dlc-installed", dlcAppId),
  openStoreDlc: (dlcAppId) => ipcRenderer.invoke("steam:open-store-dlc", dlcAppId),
  activateAchievement: (name) => ipcRenderer.invoke("steam:achievement", name),
});
