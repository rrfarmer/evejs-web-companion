import { hasGmMenu, ROLE_WORLDMOD, sessionHasRole } from "./gmWrites.ts";

export interface RackGmCommand {
  readonly label: string;
  run(shift: boolean): Promise<void>;
}

interface Source {
  readonly typeID: number;
  readonly moduleID: number;
  role: () => string | null | undefined;
  current: () => boolean;
  damaged: () => boolean;
  quantity: (caption: string, max: number, current: () => boolean) => Promise<number | null>;
  send: (line: string) => Promise<boolean>;
}

/** In-flight equipment actions from GetGMTypeMenu. A loaded gun's menu still
 * acts on the fitted launcher even when the displayed charge has its own ID. */
export function rackGmCommands(source: Source): RackGmCommand[] {
  const { moduleID, typeID } = source;
  const current = () => source.current() && hasGmMenu(source.role());
  if (!current()) return [];
  const commands: RackGmCommand[] = [];
  const create = () => current() && sessionHasRole(source.role(), ROLE_WORLDMOD);
  const damaged = () => current() && source.damaged();

  const grant = (label: string, prefix: string, allowed: () => boolean) => {
    if (!allowed()) return;
    commands.push({ label, async run(shift) {
      if (!allowed()) return;
      const count = shift ? await source.quantity(prefix.split(" ")[0]!, 2_147_483_647, allowed) : 1;
      if (count && allowed()) await source.send(`${prefix} ${typeID} ${count}`);
    } });
  };
  grant("WM: /create this type", "/create", create);
  grant("GM: /load me this type", "/load me", current);
  commands.push({ label: "GM: /fit me this type", async run(shift) {
    if (!current()) return;
    const count = shift ? await source.quantity("/Fit", 8, current) : 1;
    // The client handles /loop itself. A quantity after the type would request a bay grant.
    for (let i = 0; i < (count ?? 0) && current(); i++) {
      if (!await source.send(`/fit me ${typeID}`)) break;
    }
  } });
  const single = (label: string, line: string, allowed = current) => {
    if (allowed()) commands.push({ label, async run() { if (allowed()) await source.send(line); } });
  };
  single("GM: /unload me this item", `/unload me ${moduleID}`);
  single("GM: /unload me this type", `/unload me ${typeID}`);
  single("GM: Repair this module", `/heal ${moduleID}`, damaged);
  return commands;
}
