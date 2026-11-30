// What the Industry Manager's window draws (the browser only; see plugin.ts).

import { definePluginViews, type GlobalWindowView } from "../../web/src/plugin-api/index.ts";
import IndustryManager from "./ui/IndustryManager.svelte";

export default definePluginViews({
  id: "industry-manager",
  windows: { "plugin:industry-manager": IndustryManager as GlobalWindowView },
});
