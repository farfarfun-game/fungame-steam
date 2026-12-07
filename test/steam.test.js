import assert from "node:assert/strict";
import test from "node:test";
import { createSteamRuntime, initSteamRuntime } from "../src/steam.js";

test("gracefully degrades to non-Steam runtime when steamworks.js is absent", async () => {
  const runtime = await initSteamRuntime({ appId: 480 });
  assert.equal(runtime.isSteamRuntime, false);
  assert.equal(runtime.appId, null);
  assert.equal(await runtime.getAuthTicket(), null);
  assert.equal(await runtime.isDlcInstalled(3001004), false);
  assert.equal(await runtime.activateAchievement("WIN_FIRST_LEVEL"), false);
});

test("bridges auth ticket, DLC ownership, overlay store, and achievements when Steam client is injected", async () => {
  let overlayTarget = null;
  let unlockedAchievement = null;
  const fakeClient = {
    auth: {
      getAuthTicketForWebApi: async (identity) => ({
        getBytes: () => Buffer.from(`ticket:${identity}`, "utf8"),
      }),
    },
    apps: {
      isDlcInstalled: (dlcAppId) => dlcAppId === 3001004,
    },
    overlay: {
      activateToStore: (dlcAppId) => {
        overlayTarget = dlcAppId;
      },
    },
    achievement: {
      activate: (name) => {
        unlockedAchievement = name;
        return true;
      },
    },
  };

  const runtime = createSteamRuntime({ client: fakeClient, appId: 3001000 });
  assert.equal(runtime.isSteamRuntime, true);
  assert.equal(runtime.appId, 3001000);
  const ticketHex = await runtime.getAuthTicket("fungame");
  assert.equal(Buffer.from(ticketHex, "hex").toString("utf8"), "ticket:fungame");
  assert.equal(await runtime.isDlcInstalled(3001004), true);
  assert.equal(await runtime.isDlcInstalled(9999999), false);
  assert.equal(await runtime.openStoreDlc(3001004), true);
  assert.equal(overlayTarget, 3001004);
  assert.equal(await runtime.activateAchievement("LEVEL_20_CLEAR"), true);
  assert.equal(unlockedAchievement, "LEVEL_20_CLEAR");
});
