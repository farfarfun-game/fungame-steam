const EXTERNAL_PROTOCOLS = new Set(["https:", "http:", "mailto:"]);
export const CASDOOR_OIDC_ORIGIN = "https://id.farfarfun.com";

function parse(url) {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

function hasUserInfo(u) {
  return u.username !== "" || u.password !== "";
}

function isCasdoorOidcOrigin(u) {
  return (
    u.protocol === "https:" &&
    u.hostname === "id.farfarfun.com" &&
    (u.port === "" || u.port === "443") &&
    !hasUserInfo(u)
  );
}

// 允许导航到本 origin 与 Casdoor OIDC 登录页 (https://id.farfarfun.com:443)。
export function isAllowedNavigation(url, origin) {
  const u = parse(url);
  if (u === null || hasUserInfo(u)) return false;
  return u.origin === origin || isCasdoorOidcOrigin(u);
}

// 外链只放行 http/https/mailto 交给系统浏览器;file:、javascript:、自定义 scheme 及带 userinfo 的主机欺骗 URL 一律拒绝。
export function isSafeExternalUrl(url) {
  const u = parse(url);
  return u !== null && EXTERNAL_PROTOCOLS.has(u.protocol) && !hasUserInfo(u);
}

// 对 webContents 安装导航限制。openExternal 由调用方注入(shell.openExternal)。
export function installNavigationGuards(webContents, { origin, openExternal }) {
  const handleNav = (event, url) => {
    if (isAllowedNavigation(url, origin)) return;
    event.preventDefault();
    if (isSafeExternalUrl(url)) openExternal(url);
  };
  webContents.on("will-navigate", handleNav);
  webContents.on("will-redirect", handleNav);
  webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url) && !isAllowedNavigation(url, origin)) openExternal(url);
    return { action: "deny" };
  });
  webContents.on("will-attach-webview", (event) => event.preventDefault());
}
