"""Measure stock piercing choices, simultaneous wear and removal in native recustomization."""
from types import FunctionType

import blue
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def measure():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable Arnon wardrobe fixture')
    pilot = session.charid
    character = sm.GetService('character')
    method = character.GetAvailableTypesByCategory.__func__
    ordinary = FunctionType(method.func_code, dict(method.func_globals, ROLE_CONTENT=0),
                            method.func_name, method.func_defaults, method.func_closure)
    groups = ('earslow', 'earshigh', 'nose', 'nostril', 'brow', 'lips', 'chin')
    slots = {'accessories/' + group: group for group in groups}
    locations = {key: next(row.modifierLocationID for row in cfg.paperdollModifierLocations if row.modifierKey == key)
                 for key in slots}
    catalogue = {}
    for gender in ('female', 'male'):
        catalogue[gender] = {group: sorted(resource for resource, _, type_id in ordinary(character, path, gender, 8)
                                           if type_id is None)
                             for path, group in slots.iteritems()}
    expected = {'earslow': 614, 'earshigh': 640, 'nose': 696, 'brow': 910, 'lips': 612, 'chin': 636}
    if any(resource not in catalogue['female'][group] for group, resource in expected.iteritems()):
        raise RuntimeError('The pinned client did not offer all representative stock piercings')

    window = PreviewCharacterWnd.Open(charID=pilot)
    try:
        for _ in range(75):
            context = window.previewContainer.context
            if context and context.character and getattr(context, 'boundingBox', None):
                break
            blue.pyos.synchro.SleepWallclock(180)
        else:
            raise RuntimeError('No completed native wardrobe preview')

        def snapshot():
            rows = {row.modifierLocationID: row.paperdollResourceID
                    for row in character.GetCharacterAppearanceInfo(pilot).modifiers}
            manager = context.character.doll.buildDataManager
            visible = [dict(path=mod.respath, meshes=len(mod.meshes))
                       for mod in manager.GetModifiersAsList() if mod.weight > 0 and '/'.join(mod.respath.split('/')[:2]) in slots]
            return dict(slots={group: rows.get(locations[path], 0) for path, group in slots.iteritems()},
                        visible=visible)

        for resource in expected.values():
            row = cfg.paperdollResources.Get(resource)
            character.ApplyTypeToDoll(pilot, row.resPath, doUpdate=False)
        context.character.Update()
        context.character.WaitForUpdate()
        equipped = snapshot()
        for group in ('nose', 'chin'):
            character.ApplyItemToDoll(pilot, 'accessories/' + group, None, removeFirst=True, doUpdate=False)
        context.character.Update()
        context.character.WaitForUpdate()
        removed = snapshot()
        return dict(pilot=pilot, station=session.stationid, locations={slots[path]: location for path, location in locations.iteritems()},
                    catalogue=catalogue, equipped=equipped, removed=removed)
    finally:
        PreviewCharacterWnd.CloseIfOpen()


result = measure()
