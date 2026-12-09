"""Measure the docked Scarring slider positions and saved appearance rows."""
from types import FunctionType

import blue
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def measure():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable Arnon scarring fixture')
    pilot = session.charid
    service = sm.GetService('character')
    category = 'makeup/scarring'
    method = service.GetAvailableTypesByCategory.__func__
    ordinary = FunctionType(method.func_code, dict(method.func_globals, ROLE_CONTENT=0),
                            method.func_name, method.func_defaults, method.func_closure)
    catalogue = {}
    for gender in ('female', 'male'):
        rows = ordinary(service, category, gender, 8)
        catalogue[gender] = [dict(id=resource, path=data[0], position=(index + 1) / float(len(rows)))
                             for index, (resource, data, _) in enumerate(rows)]

    window = PreviewCharacterWnd.Open(charID=pilot)
    try:
        for _ in range(75):
            context = window.previewContainer.context
            if context and context.character and getattr(context, 'boundingBox', None):
                break
            blue.pyos.synchro.SleepWallclock(180)
        else:
            raise RuntimeError('No completed native full-body preview')

        def snapshot():
            data = service.GetCharacterAppearanceInfo(pilot)
            mod = service.GetModifierByCategory(pilot, category)
            return dict(styles=[row.paperdollResourceID for row in data.modifiers if row.modifierLocationID == 24],
                        colors=[(row.colorID, row.colorNameA, row.colorNameBC, row.weight, row.gloss) for row in data.colors],
                        twist=dict(mod.mapTN) if mod else {}, specular=dict(mod.mapSRG) if mod else {},
                        weight=mod.weight if mod else None)

        original = snapshot()
        resource = cfg.paperdollResources.Get(97)
        service.ApplyTypeToDoll(pilot, resource.resPath, doUpdate=False)
        context.character.Update()
        context.character.WaitForUpdate()
        edited = snapshot()
        service.ApplyItemToDoll(pilot, category, None, removeFirst=True, doUpdate=False)
        context.character.Update()
        context.character.WaitForUpdate()
        return dict(pilot=pilot, station=session.stationid, catalogue=catalogue, original=original,
                    edited=edited, removed=snapshot())
    finally:
        PreviewCharacterWnd.CloseIfOpen()


result = measure()
