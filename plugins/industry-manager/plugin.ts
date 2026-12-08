// THE INDUSTRY MANAGER - a blueprint's whole build tree down to raw materials,
// across every pilot: saved plans, stock, owned blueprints, jobs and invention.
//
// A plugin (web/src/plugin-api): it adds one window, and its saved plans live in
// its own backend (backend.ts). The game's own Industry window - a pilot's
// blueprints, jobs and the install itself - is core's; this plugin reads the
// static recipe data through the plugin API and hands a job to that window to set
// up, never starting one itself.

import { definePlugin } from "../../web/src/plugin-api/index.ts";

export default definePlugin({
  id: "industry-manager",
  name: "Industry Manager",
  version: "1.0.0",
  apiVersion: 1,
  description: "A blueprint's whole build tree down to raw materials, with saved plans, stock across pilots, jobs and invention.",
  windows: [
    {
      id: "plugin:industry-manager",
      label: "Build",
      title: "Industry Manager",
      hint: "Industry Manager - a blueprint's whole build tree, down to raw materials",
      // A factory: a saw-tooth roof over a floor.
      glyph: ["M3 21V10l5 3V10l5 3V10l5 3V4h3v17z", "M3 21h18"],
    },
  ],
  backend: "backend.ts",
});
