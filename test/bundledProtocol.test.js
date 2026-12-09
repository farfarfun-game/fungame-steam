import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  createBundledProtocolHandler,
  injectOfflineFlag,
  isApiPath,
  readPackagedVariant,
  resolveBundledStaticFile,
  resolveShellMode,
} from "../src/bundledProtocol.js";

const SERVER_ORIGIN = "https://fungame.farfarfun.com";

function createFixtureDist() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fungame-bundled-proto-"));
  fs.writeFileSync(
    path.join(tmp, "index.html"),
    '<!doctype html><html><head><meta charset="utf-8"><title>FunGame</title></head><body><h1>FunGame Bundled</h1></body></html>',
  );
  fs.writeFileSync(path.join(tmp, "sw.js"), "self.addEventListener('fetch', () => {});");
  fs.mkdirSync(path.join(tmp, "assets"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "assets", "app.js"), "export const ok = true;");
  fs.mkdirSync(path.join(tmp, "wasm"), { recursive: true });
  fs.writeFileSync(
    path.join(tmp, "wasm", "fungame_core.wasm"),
    Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]),
  );
  fs.mkdirSync(path.join(tmp, "offline"), { recursive: true });
  fs.writeFileSync(
    path.join(tmp, "offline", "steam-experience.json"),
    JSON.stringify({ pack: "steam_experience_v1", levels: 20 }),
  );
  return tmp;
}

test("isApiPath matches /api and /api/* only", () => {
  assert.equal(isApiPath("/api"), true);
  assert.equal(isApiPath("/api/"), true);
  assert.equal(isApiPath("/api/auth/me"), true);
  assert.equal(isApiPath("/api/v1/levels/1"), true);
  assert.equal(isApiPath("/api-docs"), false);
  assert.equal(isApiPath("/apis"), false);
  assert.equal(isApiPath("/"), false);
  assert.equal(isApiPath("/offline/steam-experience.json"), false);
});

test("resolveShellMode respects precedence: envVariant -> packagedVariant -> hasBundledWeb", () => {
  // Default follows hasBundledWeb
  assert.equal(resolveShellMode({ hasBundledWeb: true }), "bundled");
  assert.equal(resolveShellMode({ hasBundledWeb: false }), "cloud");

  // packagedVariant overrides default hasBundledWeb
  assert.equal(resolveShellMode({ packagedVariant: "offline", hasBundledWeb: true }), "offline");
  assert.equal(resolveShellMode({ packagedVariant: "bundled", hasBundledWeb: true }), "bundled");
  assert.equal(resolveShellMode({ packagedVariant: "cloud", hasBundledWeb: true }), "cloud");

  // Explicit envVariant overrides packagedVariant and hasBundledWeb
  assert.equal(
    resolveShellMode({ envVariant: "cloud", packagedVariant: "offline", hasBundledWeb: true }),
    "cloud",
  );
  assert.equal(
    resolveShellMode({ envVariant: "offline", packagedVariant: "bundled", hasBundledWeb: true }),
    "offline",
  );
  assert.equal(
    resolveShellMode({ envVariant: "bundled", packagedVariant: "offline", hasBundledWeb: false }),
    "bundled",
  );

  // Unknown env/packaged values are ignored and fall back gracefully
  assert.equal(
    resolveShellMode({ envVariant: "invalid", packagedVariant: "offline", hasBundledWeb: true }),
    "offline",
  );
  assert.equal(
    resolveShellMode({ envVariant: "", packagedVariant: "unknown", hasBundledWeb: true }),
    "bundled",
  );
  assert.equal(
    resolveShellMode({ envVariant: "", packagedVariant: "", hasBundledWeb: false }),
    "cloud",
  );
});

test("readPackagedVariant reads JSON shell-variant.json and plain .shell-variant files", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fungame-variant-meta-"));
  try {
    const jsonPath = path.join(tmp, "shell-variant.json");
    const plainPath = path.join(tmp, ".shell-variant");

    assert.equal(readPackagedVariant([jsonPath, plainPath]), null);

    fs.writeFileSync(plainPath, "offline\n", "utf8");
    assert.equal(readPackagedVariant([jsonPath, plainPath]), "offline");

    fs.writeFileSync(jsonPath, JSON.stringify({ variant: "bundled" }), "utf8");
    assert.equal(readPackagedVariant([jsonPath, plainPath]), "bundled");

    fs.writeFileSync(jsonPath, "{corrupt json", "utf8");
    assert.equal(readPackagedVariant([jsonPath, plainPath]), "offline");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("injectOfflineFlag injects synchronous __FUNGAME_OFFLINE__ script into head or fallback locations", () => {
  const withHead = '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>';
  const injectedHead = injectOfflineFlag(withHead);
  assert.equal(
    injectedHead,
    '<!doctype html><html><head><script>window.__FUNGAME_OFFLINE__=true;</script><meta charset="utf-8"></head><body></body></html>',
  );
  // Idempotent if already injected
  assert.equal(injectOfflineFlag(injectedHead), injectedHead);

  const withHeadAttrs = '<html><HEAD data-env="prod"><title>X</title></HEAD></html>';
  assert.match(
    injectOfflineFlag(withHeadAttrs),
    /^<html><HEAD data-env="prod"><script>window\.__FUNGAME_OFFLINE__=true;<\/script><title>X<\/title><\/HEAD><\/html>$/,
  );

  const closingHeadOnly = "<title>X</title></head><body></body>";
  assert.equal(
    injectOfflineFlag(closingHeadOnly),
    "<title>X</title><script>window.__FUNGAME_OFFLINE__=true;</script></head><body></body>",
  );

  const noHead = "<!doctype html><body><h1>Hello</h1></body>";
  assert.equal(
    injectOfflineFlag(noHead),
    "<script>window.__FUNGAME_OFFLINE__=true;</script><!doctype html><body><h1>Hello</h1></body>",
  );
});

test("resolveBundledStaticFile handles valid assets, SPA fallback, /sw.js 404, and traversal/encoding 403", () => {
  const distDir = createFixtureDist();
  try {
    const rootRes = resolveBundledStaticFile(distDir, "/");
    assert.equal(rootRes.forbidden, false);
    assert.equal(rootRes.notFound, false);
    assert.equal(rootRes.mime, "text/html; charset=utf-8");
    assert.equal(rootRes.cacheControl, "no-cache");

    const jsRes = resolveBundledStaticFile(distDir, "/assets/app.js");
    assert.equal(jsRes.forbidden, false);
    assert.equal(jsRes.notFound, false);
    assert.equal(jsRes.mime, "application/javascript; charset=utf-8");
    assert.equal(jsRes.cacheControl, "public, max-age=31536000, immutable");

    const wasmRes = resolveBundledStaticFile(distDir, "/wasm/fungame_core.wasm");
    assert.equal(wasmRes.forbidden, false);
    assert.equal(wasmRes.mime, "application/wasm");

    const spaRes = resolveBundledStaticFile(distDir, "/play-level");
    assert.equal(spaRes.forbidden, false);
    assert.equal(spaRes.filePath, path.join(distDir, "index.html"));
    assert.equal(spaRes.cacheControl, "no-cache");

    // /sw.js is always 404 even when sw.js exists on disk
    const swRes = resolveBundledStaticFile(distDir, "/sw.js");
    assert.equal(swRes.forbidden, false);
    assert.equal(swRes.notFound, true);
    assert.equal(swRes.filePath, null);

    // Path traversal and invalid percent-encoding return forbidden
    assert.equal(resolveBundledStaticFile(distDir, "/../secret").forbidden, true);
    assert.equal(resolveBundledStaticFile(distDir, "/%2e%2e/secret").forbidden, true);
    assert.equal(resolveBundledStaticFile(distDir, "/assets/../../secret").forbidden, true);
    assert.equal(resolveBundledStaticFile(distDir, "/%E0%A4%A").forbidden, true);

    // Missing file with extension returns notFound
    const missing = resolveBundledStaticFile(distDir, "/assets/missing.js");
    assert.equal(missing.forbidden, false);
    assert.equal(missing.notFound, true);
  } finally {
    fs.rmSync(distDir, { recursive: true, force: true });
  }
});

test("createBundledProtocolHandler serves static/Wasm/offline/SPA locally and forwards /api, mutations, and cross-origin", async () => {
  const distDir = createFixtureDist();
  const upstreamCalls = [];

  const handler = createBundledProtocolHandler({
    distDir,
    targetOrigin: SERVER_ORIGIN,
    upstreamFetch: async (req) => {
      upstreamCalls.push({ url: req.url, method: req.method });
      return new Response(JSON.stringify({ upstream: true, url: req.url, method: req.method }), {
        status: 200,
        headers: { "content-type": "application/json; charset=utf-8" },
      });
    },
  });

  try {
    // 1. HTML root served locally without upstream and without offline flag injection
    const htmlRes = await handler(new Request(`${SERVER_ORIGIN}/`));
    assert.equal(htmlRes.status, 200);
    assert.equal(htmlRes.headers.get("content-type"), "text/html; charset=utf-8");
    assert.equal(htmlRes.headers.get("cache-control"), "no-cache");
    const htmlBody = await htmlRes.text();
    assert.match(htmlBody, /FunGame Bundled/);
    assert.equal(htmlBody.includes("__FUNGAME_OFFLINE__"), false);

    // 2. JS asset served locally with immutable cache
    const jsRes = await handler(new Request(`${SERVER_ORIGIN}/assets/app.js`));
    assert.equal(jsRes.status, 200);
    assert.equal(jsRes.headers.get("content-type"), "application/javascript; charset=utf-8");
    assert.equal(jsRes.headers.get("cache-control"), "public, max-age=31536000, immutable");
    assert.equal(await jsRes.text(), "export const ok = true;");

    // 3. Wasm asset served locally with application/wasm
    const wasmRes = await handler(new Request(`${SERVER_ORIGIN}/wasm/fungame_core.wasm`));
    assert.equal(wasmRes.status, 200);
    assert.equal(wasmRes.headers.get("content-type"), "application/wasm");
    const wasmBytes = Buffer.from(await wasmRes.arrayBuffer());
    assert.deepEqual(wasmBytes.subarray(0, 4), Buffer.from([0x00, 0x61, 0x73, 0x6d]));

    // 4. Offline JSON served locally
    const offlineJsonRes = await handler(new Request(`${SERVER_ORIGIN}/offline/steam-experience.json`));
    assert.equal(offlineJsonRes.status, 200);
    assert.equal(offlineJsonRes.headers.get("content-type"), "application/json; charset=utf-8");
    assert.deepEqual(await offlineJsonRes.json(), { pack: "steam_experience_v1", levels: 20 });

    // 5. SPA fallback route /play-level served locally
    const spaRes = await handler(new Request(`${SERVER_ORIGIN}/play-level?id=7`));
    assert.equal(spaRes.status, 200);
    assert.equal(spaRes.headers.get("content-type"), "text/html; charset=utf-8");
    assert.equal(spaRes.headers.get("cache-control"), "no-cache");
    assert.match(await spaRes.text(), /FunGame Bundled/);

    // 6. /sw.js returns 404 without hitting upstream
    const swRes = await handler(new Request(`${SERVER_ORIGIN}/sw.js`));
    assert.equal(swRes.status, 404);

    // 7. Traversal /../secret (raw URL and percent-encoded Request) returns 403
    const traversalRawRes = await handler({ url: `${SERVER_ORIGIN}/../secret`, method: "GET" });
    assert.equal(traversalRawRes.status, 403);
    const traversalEncodedSlashRes = await handler(new Request(`${SERVER_ORIGIN}/%2e%2e%2fsecret`));
    assert.equal(traversalEncodedSlashRes.status, 403);
    const traversalBackslashRes = await handler(new Request(`${SERVER_ORIGIN}/..%5csecret`));
    assert.equal(traversalBackslashRes.status, 403);

    // 8. HEAD returns empty body with headers without hitting upstream
    const headRes = await handler(new Request(`${SERVER_ORIGIN}/assets/app.js`, { method: "HEAD" }));
    assert.equal(headRes.status, 200);
    assert.equal(headRes.headers.get("content-type"), "application/javascript; charset=utf-8");
    assert.equal(headRes.headers.get("cache-control"), "public, max-age=31536000, immutable");
    assert.equal(await headRes.text(), "");

    // None of the local requests above should have called upstreamFetch
    assert.equal(upstreamCalls.length, 0);

    // 9. /api/* GET and POST forwarded to upstreamFetch
    const apiGetRes = await handler(new Request(`${SERVER_ORIGIN}/api/auth/me`, { method: "GET" }));
    assert.equal(apiGetRes.status, 200);
    assert.deepEqual(await apiGetRes.json(), {
      upstream: true,
      url: `${SERVER_ORIGIN}/api/auth/me`,
      method: "GET",
    });

    const apiPostRes = await handler(
      new Request(`${SERVER_ORIGIN}/api/game/settle`, {
        method: "POST",
        body: JSON.stringify({ score: 100 }),
        headers: { "content-type": "application/json" },
      }),
    );
    assert.equal(apiPostRes.status, 200);
    assert.deepEqual(await apiPostRes.json(), {
      upstream: true,
      url: `${SERVER_ORIGIN}/api/game/settle`,
      method: "POST",
    });

    // 10. Non-GET/HEAD on same-origin non-API path forwarded to upstreamFetch
    const postRes = await handler(new Request(`${SERVER_ORIGIN}/submit`, { method: "POST" }));
    assert.equal(postRes.status, 200);
    assert.equal((await postRes.json()).method, "POST");

    // 11. Cross-origin Casdoor OIDC forwarded to upstreamFetch
    const casdoorUrl = "https://id.farfarfun.com/login/oauth/authorize?client_id=fungame";
    const casdoorRes = await handler(new Request(casdoorUrl, { method: "GET" }));
    assert.equal(casdoorRes.status, 200);
    assert.deepEqual(await casdoorRes.json(), {
      upstream: true,
      url: casdoorUrl,
      method: "GET",
    });

    assert.equal(upstreamCalls.length, 4);
  } finally {
    fs.rmSync(distDir, { recursive: true, force: true });
  }
});

test("createBundledProtocolHandler with offlineOnly=true injects __FUNGAME_OFFLINE__ and returns 503 for all cloud/API traffic", async () => {
  const distDir = createFixtureDist();
  let upstreamCalled = 0;

  const handler = createBundledProtocolHandler({
    distDir,
    targetOrigin: SERVER_ORIGIN,
    offlineOnly: true,
    upstreamFetch: async () => {
      upstreamCalled += 1;
      throw new Error("upstreamFetch must never be called in offlineOnly mode");
    },
  });

  try {
    // /offline SPA fallback injects window.__FUNGAME_OFFLINE__=true synchronously inside <head>
    const offlinePageRes = await handler(new Request(`${SERVER_ORIGIN}/offline`));
    assert.equal(offlinePageRes.status, 200);
    assert.equal(offlinePageRes.headers.get("content-type"), "text/html; charset=utf-8");
    assert.equal(offlinePageRes.headers.get("cache-control"), "no-cache");
    const offlineHtml = await offlinePageRes.text();
    assert.match(offlineHtml, /<head><script>window\.__FUNGAME_OFFLINE__=true;<\/script>/);

    // Direct root index.html also gets offline flag injected
    const rootRes = await handler(new Request(`${SERVER_ORIGIN}/`));
    assert.equal(rootRes.status, 200);
    assert.match(await rootRes.text(), /window\.__FUNGAME_OFFLINE__=true;/);

    // Local assets and offline JSON continue to work without modification
    const wasmRes = await handler(new Request(`${SERVER_ORIGIN}/wasm/fungame_core.wasm`));
    assert.equal(wasmRes.status, 200);
    assert.equal(wasmRes.headers.get("content-type"), "application/wasm");

    const packRes = await handler(new Request(`${SERVER_ORIGIN}/offline/steam-experience.json`));
    assert.equal(packRes.status, 200);
    assert.deepEqual(await packRes.json(), { pack: "steam_experience_v1", levels: 20 });

    // /api/auth/session returns 503 JSON with no-store
    const apiSessionRes = await handler(new Request(`${SERVER_ORIGIN}/api/auth/session`, { method: "GET" }));
    assert.equal(apiSessionRes.status, 503);
    assert.equal(apiSessionRes.headers.get("content-type"), "application/json; charset=utf-8");
    assert.equal(apiSessionRes.headers.get("cache-control"), "no-store");
    assert.deepEqual(await apiSessionRes.json(), { detail: "Offline edition" });

    // POST mutation returns 503
    const postRes = await handler(new Request(`${SERVER_ORIGIN}/api/game/settle`, { method: "POST" }));
    assert.equal(postRes.status, 503);
    assert.deepEqual(await postRes.json(), { detail: "Offline edition" });

    // Cross-origin request returns 503
    const crossOriginRes = await handler(
      new Request("https://id.farfarfun.com/login/oauth/authorize?client_id=fungame", { method: "GET" }),
    );
    assert.equal(crossOriginRes.status, 503);
    assert.equal(crossOriginRes.headers.get("cache-control"), "no-store");
    assert.deepEqual(await crossOriginRes.json(), { detail: "Offline edition" });

    // upstreamFetch was NEVER called
    assert.equal(upstreamCalled, 0);
  } finally {
    fs.rmSync(distDir, { recursive: true, force: true });
  }
});
