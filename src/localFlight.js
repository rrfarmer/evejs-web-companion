"use strict";

// The local Three.js profile has one world. Don't inherit endpoints from a
// previous deployment, or load a native client, plugins or saved bot sessions.
function configureLocalFlight(env) {
  // Ignore legacy deployment paths and endpoints. Each transport also
  // enforces loopback itself, regardless of module initialization order.
  for (const key of Object.keys(env)) {
    if (/^EVEJS_/i.test(key)) delete env[key];
  }
  Object.assign(env, {
    EVE_LOCAL_FLIGHT: "1",
    EVE_BACKEND: "evesharper",
    HOST: "127.0.0.1",
    PORT: "26500",
    PYTHON: env.EVE_LOCAL_PYTHON || "python",
    PYTHONDONTWRITEBYTECODE: "1",
    EVE_CLIENT_BUILD: "3724492",
  });
}

// Keep top-level navigation on the offline page in both Vite and Express.
function flightNavigation(req, res, next) {
  const path = req.url.split("?", 1)[0];
  if (req.method !== "GET" || /^\/fly\/?$/.test(path) ||
      (path !== "/" && path !== "/index.html" && req.headers["sec-fetch-dest"] !== "document")) return next();
  res.writeHead(302, { location: "/fly" });
  res.end();
}

function localImage(url) {
  return url.origin === "http://127.0.0.1:26001" && !url.username && !url.password;
}

// A page may only connect back to its own HTTP/WebSocket server. The world
// serves portraits on its own loopback port. All fonts ship with the app.
function flightHeaders(port) {
  return {
    "Content-Security-Policy": [
      "default-src 'self'",
      "base-uri 'none'",
      "object-src 'none'",
      "frame-ancestors 'none'",
      "frame-src 'none'",
      "form-action 'self'",
      "style-src 'self' 'unsafe-inline'",
      "font-src 'self' data:",
      "worker-src 'self' blob:",
      "img-src 'self' data: blob: http://127.0.0.1:26001",
      "media-src 'self' blob:",
      "connect-src 'self' blob: data: ws://127.0.0.1:" + port,
    ].join("; "),
    "X-DNS-Prefetch-Control": "off",
    "Referrer-Policy": "no-referrer",
  };
}

module.exports = { configureLocalFlight, flightHeaders, flightNavigation, localImage };
