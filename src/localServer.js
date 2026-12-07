import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".ico": "image/x-icon",
};

function resolveStaticFile(distDir, pathname) {
  const cleanPath = decodeURIComponent(pathname).replace(/^\/+/, "");
  const root = path.resolve(distDir);
  const candidate = path.resolve(root, cleanPath || "index.html");
  if (candidate !== root && !candidate.startsWith(`${root}${path.sep}`)) {
    return { forbidden: true, filePath: null };
  }
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return { forbidden: false, filePath: candidate };
  }
  // SPA history fallback for routes without a file extension.
  if (!path.extname(cleanPath)) {
    const indexFile = path.join(root, "index.html");
    if (fs.existsSync(indexFile)) return { forbidden: false, filePath: indexFile };
  }
  return { forbidden: false, filePath: null };
}

function proxyApiRequest(req, res, apiBaseUrl, pathWithQuery) {
  const base = apiBaseUrl.replace(/\/+$/, "");
  const target = new URL(`${base}${pathWithQuery}`);
  const transport = target.protocol === "https:" ? https : http;
  const forwardHeaders = { ...req.headers, host: target.host };
  delete forwardHeaders.origin;
  delete forwardHeaders.referer;

  const upstream = transport.request(
    target,
    { method: req.method, headers: forwardHeaders },
    (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers);
      upstreamRes.pipe(res);
    },
  );
  upstream.on("error", (err) => {
    if (!res.headersSent) {
      res.writeHead(502, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ detail: `Upstream API unreachable: ${err.message}` }));
    }
  });
  req.pipe(upstream);
}

function tryServeOfflineBundleFallback(distDir, pathname, res) {
  if (pathname !== "/api/steam/offline-bundle") return false;
  const offlineFile = path.join(distDir, "offline", "steam-experience.json");
  if (!fs.existsSync(offlineFile)) return false;
  res.writeHead(200, { "content-type": "application/json; charset=utf-8", "x-fungame-offline": "1" });
  fs.createReadStream(offlineFile).pipe(res);
  return true;
}

/**
 * Starts a loopback-only static + `/api` proxy server for locally bundled
 * `fungame-web/dist` assets (required for Steam distribution so game code ships
 * inside the Steam package while activity/user APIs talk to `fungame-api`).
 */
export async function startLocalBundleServer({ distDir, apiBaseUrl }) {
  const resolvedDist = path.resolve(distDir);
  if (!fs.existsSync(path.join(resolvedDist, "index.html"))) {
    throw new Error(`Bundled web assets not found in: ${resolvedDist}`);
  }

  const server = http.createServer((req, res) => {
    const parsed = new URL(req.url || "/", "http://127.0.0.1");
    if (parsed.pathname === "/api/steam/offline-bundle" && !apiBaseUrl) {
      if (tryServeOfflineBundleFallback(resolvedDist, parsed.pathname, res)) return;
    }
    if (parsed.pathname === "/api" || parsed.pathname.startsWith("/api/")) {
      if (!apiBaseUrl && tryServeOfflineBundleFallback(resolvedDist, parsed.pathname, res)) {
        return;
      }
      const strippedPath = parsed.pathname.slice(4) || "/";
      if (parsed.pathname === "/api/steam/offline-bundle" && !apiBaseUrl) {
        res.writeHead(404, { "content-type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ detail: "Offline bundle not found" }));
        return;
      }
      proxyApiRequest(req, res, apiBaseUrl, `${strippedPath}${parsed.search}`);
      return;
    }

    const { forbidden, filePath } = resolveStaticFile(resolvedDist, parsed.pathname);
    if (forbidden) {
      res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
      res.end("Forbidden");
      return;
    }
    if (!filePath) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { "content-type": MIME_TYPES[ext] || "application/octet-stream" });
    fs.createReadStream(filePath).pipe(res);
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  const addr = server.address();
  const origin = `http://127.0.0.1:${addr.port}`;
  return {
    url: `${origin}/`,
    origin,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
