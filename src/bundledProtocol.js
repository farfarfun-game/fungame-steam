import fs from "node:fs";
import path from "node:path";

const VALID_VARIANTS = new Set(["cloud", "bundled", "offline"]);
const OFFLINE_FLAG_SCRIPT = "<script>window.__FUNGAME_OFFLINE__=true;</script>";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".cjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};

function normalizeVariant(value) {
  const s = String(value ?? "").trim().toLowerCase();
  return VALID_VARIANTS.has(s) ? s : null;
}

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] || "application/octet-stream";
}

function getCacheControl(filePath, cleanPath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".html") return "no-cache";
  if (cleanPath.startsWith("assets/")) return "public, max-age=31536000, immutable";
  return "no-cache";
}

function extractRawPathname(rawUrl) {
  const match = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^/?#]*([^?#]*)/.exec(String(rawUrl));
  return match ? (match[1] || "/") : null;
}

export function isApiPath(pathname) {
  return pathname === "/api" || pathname.startsWith("/api/");
}

export function injectOfflineFlag(html) {
  const src = String(html ?? "");
  if (src.includes("__FUNGAME_OFFLINE__")) return src;
  if (/<head(?:\s[^>]*)?>/i.test(src)) {
    return src.replace(/<head(?:\s[^>]*)?>/i, (m) => `${m}${OFFLINE_FLAG_SCRIPT}`);
  }
  if (/<\/head>/i.test(src)) {
    return src.replace(/<\/head>/i, (m) => `${OFFLINE_FLAG_SCRIPT}${m}`);
  }
  return `${OFFLINE_FLAG_SCRIPT}${src}`;
}

export function readPackagedVariant(candidatePaths) {
  const paths = Array.isArray(candidatePaths) ? candidatePaths : [candidatePaths];
  for (const filePath of paths) {
    if (!filePath) continue;
    try {
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) continue;
      const raw = fs.readFileSync(filePath, "utf8").trim();
      if (!raw) continue;
      if (filePath.endsWith(".json") || raw.startsWith("{")) {
        const parsed = JSON.parse(raw);
        const variant = normalizeVariant(parsed?.variant);
        if (variant) return variant;
      } else {
        const variant = normalizeVariant(raw);
        if (variant) return variant;
      }
    } catch {
      // Ignore unreadable or malformed optional variant metadata files.
    }
  }
  return null;
}

export function resolveBundledStaticFile(distDir, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(String(pathname ?? "/"));
  } catch {
    return { forbidden: true, notFound: false, filePath: null, mime: null, cacheControl: null };
  }

  if (decoded.includes("\0") || decoded.split(/[/\\]/).includes("..")) {
    return { forbidden: true, notFound: false, filePath: null, mime: null, cacheControl: null };
  }

  const normalized = decoded.replace(/\\/g, "/");
  const cleanPath = normalized.replace(/^\/+/, "");

  // Block service worker registration inside bundled Electron protocol mode.
  if (cleanPath === "sw.js") {
    return { forbidden: false, notFound: true, filePath: null, mime: null, cacheControl: null };
  }

  const root = path.resolve(distDir);
  const targetRel = cleanPath || "index.html";
  const candidate = path.resolve(root, targetRel);
  if (candidate !== root && !candidate.startsWith(`${root}${path.sep}`)) {
    return { forbidden: true, notFound: false, filePath: null, mime: null, cacheControl: null };
  }

  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return {
      forbidden: false,
      notFound: false,
      filePath: candidate,
      mime: getMimeType(candidate),
      cacheControl: getCacheControl(candidate, targetRel),
    };
  }

  // SPA history fallback for extensionless routes.
  if (!path.extname(cleanPath)) {
    const indexFile = path.join(root, "index.html");
    if (fs.existsSync(indexFile) && fs.statSync(indexFile).isFile()) {
      return {
        forbidden: false,
        notFound: false,
        filePath: indexFile,
        mime: getMimeType(indexFile),
        cacheControl: getCacheControl(indexFile, "index.html"),
      };
    }
  }

  return { forbidden: false, notFound: true, filePath: null, mime: null, cacheControl: null };
}

export function createBundledProtocolHandler({
  distDir,
  targetOrigin,
  serverOrigin,
  upstreamFetch,
  fetchUpstream,
  offlineOnly = false,
}) {
  const expectedOrigin = new URL(targetOrigin ?? serverOrigin).origin;
  const upstream = upstreamFetch ?? fetchUpstream;

  return async (request) => {
    const url = new URL(request.url);
    const method = String(request.method || "GET").toUpperCase();

    if (
      url.origin !== expectedOrigin ||
      (method !== "GET" && method !== "HEAD") ||
      isApiPath(url.pathname)
    ) {
      if (offlineOnly) {
        return new Response(JSON.stringify({ detail: "Offline edition" }), {
          status: 503,
          headers: {
            "content-type": "application/json; charset=utf-8",
            "cache-control": "no-store",
          },
        });
      }
      return upstream(request);
    }

    const rawPathname = extractRawPathname(request.url);
    const resolved = resolveBundledStaticFile(distDir, rawPathname ?? url.pathname);

    if (resolved.forbidden) {
      return new Response("Forbidden", {
        status: 403,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }

    if (resolved.notFound || !resolved.filePath) {
      return new Response("Not found", {
        status: 404,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }

    let buf = await fs.promises.readFile(resolved.filePath);
    if (offlineOnly && path.extname(resolved.filePath).toLowerCase() === ".html") {
      buf = Buffer.from(injectOfflineFlag(buf.toString("utf8")), "utf8");
    }

    return new Response(method === "HEAD" ? null : buf, {
      status: 200,
      headers: {
        "content-type": resolved.mime,
        "cache-control": resolved.cacheControl,
        "content-length": String(buf.byteLength),
      },
    });
  };
}

export function resolveShellMode({ envVariant, packagedVariant, hasBundledWeb = false } = {}) {
  const fromEnv = normalizeVariant(envVariant);
  if (fromEnv) return fromEnv;

  const fromPackaged = normalizeVariant(packagedVariant);
  if (fromPackaged) return fromPackaged;

  return hasBundledWeb ? "bundled" : "cloud";
}
