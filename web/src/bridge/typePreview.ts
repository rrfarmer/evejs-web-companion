// inventorycommon.const.turretModuleGroups in client build 3724492.
const turretGroups = new Set([
  53, 54, 55, 74, 464, 483, 501, 506, 507, 508, 509, 510, 511, 512, 524, 650, 737, 771,
  815, 862, 1122, 1245, 1327, 1328, 1329, 1330, 1331, 1332, 1333, 1426, 1431, 1432, 1433,
  1434, 1441, 1442, 1562, 1673, 1674, 1719, 1887, 1974, 1986, 2004, 2018, 4060, 4138, 4807,
]);

export function isTurretPreviewGroup(groupID: number | null): boolean {
  return groupID !== null && turretGroups.has(groupID);
}
