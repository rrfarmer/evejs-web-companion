// One of the client's .fsdbinary tables, as JSON text. Only the client's own Windows modules know their layout: on
// Windows they are run here (scripts/client-built-data.py). Elsewhere the table is the one that
// tools/Setup/Prepare-ClientData.ps1 decoded on Windows (src/clientData/preparedClientData.js).

import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import preparedClientData from "../../../src/clientData/preparedClientData.js";

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "scripts", "client-built-data.py");

/** The table of `name` ("graphicIDs"), or one attribute of its rows, or the rows of the keys given. */
export function clientTable(rf, clientDir, name, { attribute = null, keys = null } = {}) {
  const loader = `${name}Loader`;
  if (process.platform !== "win32") {
    const prepared = preparedClientData.findPreparedClientData({ clientRoot: clientDir });
    if (!prepared.folder) throw new Error(`${name}: ${prepared.problem}`);
    return preparedClientData.printedTable(prepared.folder, { loader, attribute, keys });
  }
  const entry = rf.entry(`res:/staticdata/${name.toLowerCase()}.fsdbinary`);
  if (!entry) throw new Error(`The client has no res:/staticdata/${name.toLowerCase()}.fsdbinary`);
  const args = [SCRIPT, path.join(clientDir, "tq", "bin64"), loader, path.join(clientDir, "ResFiles", ...entry.blob.split("/"))];
  if (attribute) args.push(attribute);
  if (keys) args.push(`keys=${keys.join(",")}`);
  const py = spawnSync(process.env.PYTHON ?? "python", args, { encoding: "utf8", maxBuffer: 256 << 20 });
  if (py.status !== 0) throw new Error(`${name}: client-built-data.py failed: ${py.stderr || py.error?.message}`);
  return py.stdout;
}
