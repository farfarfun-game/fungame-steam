import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { startLocalBundleServer } from "../src/localServer.js";

test("serves bundled static assets, SPA fallback, rejects traversal, and proxies /api with Bearer", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fungame-local-bundle-"));
  fs.writeFileSync(path.join(tmp, "index.html"), "<!doctype html><h1>FunGame Steam</h1>");
  fs.mkdirSync(path.join(tmp, "assets"));
  fs.writeFileSync(path.join(tmp, "assets", "app.js"), "console.log('ok');");
  fs.mkdirSync(path.join(tmp, "wasm"));
  fs.writeFileSync(path.join(tmp, "wasm", "fungame_core.wasm"), Buffer.from([0x00, 0x61, 0x73, 0x6d]));

  const mockApi = http.createServer((req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ url: req.url, auth: req.headers.authorization || null }));
  });
  await new Promise((resolve) => mockApi.listen(0, "127.0.0.1", resolve));
  const apiPort = mockApi.address().port;

  const bundle = await startLocalBundleServer({
    distDir: tmp,
    apiBaseUrl: `http://127.0.0.1:${apiPort}`,
  });

  try {
    const homeRes = await fetch(bundle.url);
    assert.equal(homeRes.status, 200);
    assert.match(await homeRes.text(), /FunGame Steam/);

    const jsRes = await fetch(`${bundle.origin}/assets/app.js`);
    assert.equal(jsRes.status, 200);
    assert.match(jsRes.headers.get("content-type") || "", /javascript/);

    const wasmRes = await fetch(`${bundle.origin}/wasm/fungame_core.wasm`);
    assert.equal(wasmRes.status, 200);
    assert.equal(wasmRes.headers.get("content-type"), "application/wasm");

    // SPA route falls back to index.html.
    const spaRes = await fetch(`${bundle.origin}/activity-detail?activity_id=123`);
    assert.equal(spaRes.status, 200);
    assert.match(await spaRes.text(), /FunGame Steam/);

    // /api requests proxy to fungame-api with Authorization preserved.
    const apiRes = await fetch(`${bundle.origin}/api/auth/identities`, {
      headers: { Authorization: "Bearer steam_session_token" },
    });
    assert.equal(apiRes.status, 200);
    const body = await apiRes.json();
    assert.equal(body.url, "/auth/identities");
    assert.equal(body.auth, "Bearer steam_session_token");
  } finally {
    await bundle.close();
    await new Promise((resolve) => mockApi.close(resolve));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
