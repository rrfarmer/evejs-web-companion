"""Measure installed placeholder apparel and the piercing choices in the native docked picker."""

from types import FunctionType

import evetypes
from charactercreator import const as cc_const


def measure():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the Arnon wardrobe observer')
    character = sm.GetService('character')
    method = character.GetAvailableTypesByCategory.__func__
    ordinary = FunctionType(method.func_code, dict(method.func_globals, ROLE_CONTENT=0),
                            method.func_name, method.func_defaults, method.func_closure)
    slots = (cc_const.p_earslow, cc_const.p_earshigh, cc_const.p_nose, cc_const.p_nostril,
             cc_const.p_brow, cc_const.p_lips, cc_const.p_chin)
    generic = 'accessories/piercings'
    races = (1, 2, 4, 8)
    results = {}

    for gender in ('female', 'male'):
        def find(category, race):
            return ordinary(character, category, gender, race)

        candidates = {}
        for row in cfg.paperdollResources.rows:
            if row.resGender != (gender == 'male'):
                continue
            path = row.resPath.lower()
            if ((path.startswith(generic + '/') and row.typeID is None) or
                    (path.startswith('outer/') and row.typeID == -1)):
                candidates[row.paperdollResourceID] = dict(path=path, typeID=row.typeID)

        # ListTypes reflects available client resources. The picker separately applies its slot and ownership rules.
        def listed_ids(category):
            return {character.GetAssetAndTypeIDsFromPath(gender, path)[0]
                    for path in character.factory.ListTypes(gender, category)}

        installed_generic = listed_ids(generic)
        installed_outer = listed_ids('outer')
        by_race = {}
        parent = set()
        ordinary_outer = set()
        force_outer = set()
        for race in races:
            by_race[race] = {slot: sorted(resource for resource, _, type_id in find(slot, race) if type_id is None)
                             for slot in slots}
            parent.update(resource for resource, _, _ in find(generic, race))
            ordinary_outer.update(resource for resource, _, _ in find('outer', race))
            force_outer.update(resource for resource, _, _ in ordinary(character, 'outer', gender, race, forceAllTypes=True))

        results[gender] = dict(stock=by_race,
                               generic=[dict(id=resource, category=info['path'], installed=resource in installed_generic,
                                             inGenericQuery=resource in parent)
                                        for resource, info in sorted(candidates.items()) if info['typeID'] is None],
                               placeholderOuter=[dict(id=resource, category=info['path'], installed=resource in installed_outer,
                                                      ordinary=resource in ordinary_outer, content=resource in force_outer)
                                                 for resource, info in sorted(candidates.items()) if info['typeID'] == -1])

    return dict(pilot=session.charid, station=session.stationid, slots=slots,
                hasGenericSlot=any(row.modifierKey == generic for row in cfg.paperdollModifierLocations),
                placeholderTypeExists=evetypes.Exists(-1), models=results)


result = measure()
