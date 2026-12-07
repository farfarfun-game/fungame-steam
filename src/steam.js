/**
 * Optional Steamworks runtime bridge.
 *
 * When `steamworks.js` is bundled and the Steam client is running, exposes
 * auth ticket generation, DLC ownership checks, Steam Overlay store links, and
 * achievements to the renderer via Electron preload IPC. Gracefully degrades to
 * a no-op runtime for non-Steam builds or local development.
 */

export function createSteamRuntime({ client = null, appId = null, openExternal = null } = {}) {
  const isSteamRuntime = Boolean(client);
  return {
    isSteamRuntime,
    appId: isSteamRuntime ? appId : null,
    async getAuthTicket(identity = "fungame") {
      if (!client?.auth?.getAuthTicketForWebApi) return null;
      const ticket = await client.auth.getAuthTicketForWebApi(identity);
      if (typeof ticket === "string") return ticket;
      if (ticket?.getBytes) return Buffer.from(ticket.getBytes()).toString("hex");
      return null;
    },
    async isDlcInstalled(dlcAppId) {
      if (!Number.isInteger(dlcAppId) || dlcAppId <= 0) return false;
      if (!client?.apps?.isDlcInstalled) return false;
      return Boolean(client.apps.isDlcInstalled(dlcAppId));
    },
    async openStoreDlc(dlcAppId) {
      if (!Number.isInteger(dlcAppId) || dlcAppId <= 0) return false;
      if (client?.overlay?.activateToStore) {
        client.overlay.activateToStore(dlcAppId, 0);
        return true;
      }
      if (openExternal) {
        await openExternal(`https://store.steampowered.com/app/${dlcAppId}`);
        return true;
      }
      return false;
    },
    async activateAchievement(name) {
      if (typeof name !== "string" || !name.trim()) return false;
      if (!client?.achievement?.activate) return false;
      return Boolean(client.achievement.activate(name.trim()));
    },
  };
}

export async function initSteamRuntime({ appId = Number(process.env.STEAM_APP_ID || 0) || null, openExternal = null } = {}) {
  try {
    const mod = await import("steamworks.js");
    const steamworks = mod.default || mod;
    const client = appId ? steamworks.init(appId) : steamworks.init();
    return createSteamRuntime({ client, appId, openExternal });
  } catch {
    return createSteamRuntime({ client: null, appId: null, openExternal });
  }
}
