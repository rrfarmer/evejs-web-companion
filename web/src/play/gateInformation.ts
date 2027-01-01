import { securityClass, SECURITY_CLASS } from "../bridge/systemSecurity.ts";

/** The status code is data. Only a known code may request a local texture. */
const notices = {
  INCURSION: ["Incursion", "ongoingincursion", true],
  TRIGLAVIAN_INVASION_LEVEL_0: ["Invasion", "triglavianincursion_level0", true],
  TRIGLAVIAN_INVASION_LEVEL_1: ["Invasion", "triglavianincursion_level1", true],
  TRIGLAVIAN_INVASION_LEVEL_2: ["Invasion", "triglavianincursion_level2", true],
  FW_NORMAL: ["FwNormal", "factional_warfare", false],
  FW_CONTESTED: ["FwContested", "factional_warfare_warning", true],
  SOV_NORMAL: ["SovNormal", "systemcontrol_contested", false],
  SOV_CONTESTED: ["SovContested", "systemcontrol_contested_warning", true],
  DANGER_NORMAL: ["DangerNormal", "shipdeaths_low", false],
  DANGER_CAUTION: ["DangerCaution", "shipdeaths_mid", false],
  DANGER_HIGH: ["DangerHigh", "shipdeaths_high", true],
  GATE_CLOSED: ["GateClosed", "trafficcontrol_closed", false],
  GATE_OPEN: ["GateOpen", "trafficcontrol_open", false],
  TRAFFIC_LOW: ["TrafficLow", "trafficlevels_low", false],
  TRAFFIC_MEDIUM: ["TrafficMedium", "trafficlevels_average", false],
  TRAFFIC_HIGH: ["TrafficHigh", "trafficlevels_high", true],
} as const;

const directory = "res:/UI/Texture/classes/gatenotifications/";
const prefix = "UI/GateIcons/";
export const gateInfoWords = [
  "UI/InfoWindow/TabNames/Jumps", "UI/InfoWindow/TabNames/GateIcons", "UI/Common/Jump",
  "UI/InfoWindow/DestinationInSolarsystem", prefix + "Hazardous", prefix + "SecurityStatus",
  prefix + "CurrentSystemOwner", prefix + "DestSystemOwner",
  ...new Set(Object.values(notices).map(([key]) => prefix + key)),
];

/** PanelGateIcons uses the static security classes. Safe to high is an
 * ordinary transition. A closed gate has a traffic control icon of its own. */
export function gateHazard(origin: number | null, destination: number | null): boolean {
  if (origin === null || destination === null) return false;
  const end = securityClass(destination);
  return end <= SECURITY_CLASS.low && end < securityClass(origin);
}

export function gateIconRows(icons: readonly string[], crossing: boolean) {
  return icons.flatMap(code => {
    const rating = /^SEC_(0_[0-9]|1_0)$/.exec(code);
    if (!rating && !Object.hasOwn(notices, code)) return [];
    const [key, name, hazard] = rating ? ["SecurityStatus", "systemsecurity_" + rating[1], crossing] as const
      : notices[code as keyof typeof notices];
    return [{ code, label: prefix + key, path: directory + "stargate_" + name + ".dds", hazard }];
  });
}
