"""Read the installed ballparkCommon.docking tables: each structure type's undock categories and the group mapping."""
import evetypes
from ballparkCommon import docking
from eve.common.lib import appConst
categories = dict(small=appConst.SMALL_UNDOCKPOINT_CATEGORY, large=appConst.LARGE_UNDOCKPOINT_CATEGORY,
                  capital=appConst.CAPITAL_UNDOCKPOINT_CATEGORY, supercapital=appConst.SUPERCAPITAL_UNDOCKPOINT_CATEGORY)
structures = {}
for typeID in evetypes.GetTypeIDsByCategory(const.categoryStructure):
    directions = docking.GetUndockDirections(typeID)
    keys = sorted(key for key in directions.keys() if key is not None)
    if keys:
        structures[typeID] = keys
result = dict(
    categories=categories,
    groupMapping=dict((int(k), v) for k, v in docking.GROUP_MAPPING.items()),
    oneWay=dict((int(k), v) for k, v in docking.ONE_WAY_UNDOCKS_BY_STRUCTURE_TYPE.items()),
    excluded=dict((int(k), [int(g) for g in v]) for k, v in docking.EXCLUDED_DOCKS_BY_STRUCTURE_TYPE.items()),
    structures=structures,
    samples=dict(astrahusCharon=docking.CanDock(35832, 20185), astrahusRifter=docking.CanDock(35832, 587),
                 fortizarCharon=docking.CanDock(35833, 20185), raitaruNaglfar=docking.CanDock(35825, 19722)),
)
