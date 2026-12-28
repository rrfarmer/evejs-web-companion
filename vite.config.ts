// Vite build for the TS web stack (goal R1b). The TS app lives in web/ and
// builds into public/dist/, which src/server.js serves at the ROOT — this is
// the only app now. No dev server is required to ship: `npm run build:web`
// then `npm start` is the production arrangement.
//
// R45: the vanilla app that used to own "/" (public/index.html, app.js,
// styles.css, commandClient.js, eventClient.js, mutationScope.js) is deleted.
// It had been dead since R9b — all six of its tabs fetched a retired route
// family and got index.html back with a 200, so nothing ever surfaced the
// breakage. The SPA became a strict superset at R41 and now serves "/".
//
// Dev arrangement (optional): `npm run dev:web` runs the Vite dev server on
// its default port (5173) and proxies /api and /icon-cache to the running BFF
// (default http://127.0.0.1:26500), so the TS app can iterate with hot reload
// while the BFF keeps owning auth, the bridge proxy, and static vanilla pages.
// Override the proxy target with EVEJS_WEB_BFF_URL if the BFF runs elsewhere.
import { defineConfig, loadEnv, type Plugin } from "vite";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
// View library (locked by the R2 spike): Svelte 5. Components stay thin pure
// readers of the framework-agnostic signal store (web/src/store), which
// implements the Svelte store contract so `$slice` auto-subscription works.
import { svelte } from "@sveltejs/vite-plugin-svelte";
// Styling (goal R8): Tailwind CSS v4 via its first-party Vite plugin. The
// CSS-first entry (web/src/styles.css: `@import "tailwindcss"`) is imported
// from main.ts, so Vite emits the compiled Tailwind bundle into public/dist/
// alongside the app and the built index.html links it. Presentation only —
// no change to the store, flow, or bridge.
import tailwindcss from "@tailwindcss/vite";

const localFlight = loadEnv("development", __dirname, "EVE_LOCAL_FLIGHT").EVE_LOCAL_FLIGHT === "1";
const bffTarget = (!localFlight && process.env.EVEJS_WEB_BFF_URL) || "http://127.0.0.1:26500";
const { flightHeaders, flightNavigation } = createRequire(path.join(__dirname, "vite.config.ts"))("./src/localFlight.js");

// Keep the standalone viewers usable with their own selected build.
function localClientAssets(): Plugin {
  return {
    name: "client-assets",
    configureServer(server) {
      const { createClientAssets } = createRequire(path.join(__dirname, "vite.config.ts"))("./src/clientData/clientAssets.js");
      if (localFlight) server.middlewares.use(flightNavigation);
      else server.middlewares.use("/client-assets", createClientAssets());

      // Recorded Destiny feeds are dev-only.
      const feeds = path.resolve(__dirname, "_local", "play-feed");
      server.middlewares.use("/play-feed", (req, res, next) => {
        const name = path.basename(decodeURIComponent((req.url ?? "/").split("?")[0] ?? "/"));
        const file = path.join(feeds, name);
        if (!/\.json$/.test(name) || !fs.existsSync(file)) return next();
        res.setHeader("content-type", "application/json");
        fs.createReadStream(file).pipe(res);
      });
    },
  };
}

// The BFF's Destiny code (src/gamePort/destiny, CommonJS) bundled for the browser on demand, so the
// play page's park is the very code the BFF runs. `import { Park } from "virtual:destiny"`.
function destinyForTheBrowser(): Plugin {
  const id = "virtual:destiny";
  const resolved = "\0" + id;
  const src = (p: string) => JSON.stringify(path.resolve(__dirname, "src", p).replace(/\\/g, "/"));
  const entry = [
    `export { Park } from ${src("gamePort/destiny/park.js")};`,
    `export { Ballpark } from ${src("gamePort/destiny/ballpark.js")};`,
    `export { MODE, MODE_NAME, readState } from ${src("gamePort/destiny/state.js")};`,
    `export { readFeedItem, applyToPark, rebaseDelta } from ${src("gamePort/destiny/feed.js")};`,
    `export { marshalDecode } from ${src("gameProtocol/marshal.js")};`,
    `export { projectSpace, kindOf, CATEGORY, GROUP } from ${src("gamePort/spaceProjection.js")};`,
  ].join("\n");
  return {
    name: "destiny-for-the-browser",
    resolveId: (source) => (source === id ? resolved : null),
    async load(loading) {
      if (loading !== resolved) return null;
      const { rolldown } = await import("rolldown");
      const bundle = await rolldown({
        input: "destiny-entry",
        platform: "browser",
        cwd: __dirname,
        transform: { inject: { Buffer: ["buffer", "Buffer"] } },
        plugins: [{ name: "entry", resolveId: (s) => (s === "destiny-entry" ? s : null), load: (s) => (s === "destiny-entry" ? entry : null) }],
      });
      const { output } = await bundle.generate({ format: "esm" });
      await bundle.close();
      for (const file of ["gamePort/destiny/park.js", "gamePort/destiny/ballpark.js", "gamePort/destiny/state.js", "gamePort/destiny/feed.js", "gamePort/spaceProjection.js", "gameProtocol/marshal.js", "gameProtocol/marshalStringTable.js"]) {
        this.addWatchFile(path.resolve(__dirname, "src", file));
      }
      return output[0]?.code ?? "";
    },
  };
}

export default defineConfig({
  root: "web",
  plugins: [svelte(), tailwindcss(), localClientAssets(), destinyForTheBrowser()],
  // Built asset URLs are absolute under "/" because the Express static
  // middleware serves public/dist/ AT THE ROOT (R45). This must stay in step
  // with where src/server.js mounts the build: emit /dist/assets/* while the
  // document is served at "/" and the browser gets a document that loads and
  // two assets that 404 — a blank page with no error anywhere.
  base: "/",
  build: {
    // Keep the output in its OWN directory. Pointing outDir at public/ itself
    // would let emptyOutDir wipe sibling files on every build.
    outDir: "../public/dist",
    emptyOutDir: true,
    sourcemap: true,
  },
  server: {
    // Vite does not read PORT on its own. Honouring it lets a second dev server
    // run alongside one that already holds 5173 (two sessions iterating at once)
    // without either having to be stopped. Unset, it is the usual 5173.
    port: localFlight ? 5173 : Number(process.env.PORT) || 5173,
    ...(localFlight ? { host: "127.0.0.1", strictPort: true, headers: flightHeaders(5173) } : {}),
    proxy: {
      // ws: the page's requests go on its socket (/api/socket, app/pageFetch.ts) unless told otherwise; a proxy
      // that does not carry the upgrade leaves every socket request waiting.
      "/api": { target: bffTarget, ws: true },
      "/icon-cache": bffTarget,
      // The installed client's own pictures, as the BFF serves them (src/clientData/clientTextures.js).
      "/client-res": bffTarget,
      ...(localFlight ? { "/client-assets": bffTarget } : {}),
    },
  },
});
