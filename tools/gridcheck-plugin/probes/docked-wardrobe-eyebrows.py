"""Measure eyebrow style selection, shared hair tint, and saved rows."""
from types import FunctionType

import blue
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def measure():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable Arnon eyebrows fixture')
    pilot = session.charid
    service = sm.GetService('character')
    category = 'makeup/eyebrows'
    method = service.GetAvailableTypesByCategory.__func__
    ordinary = FunctionType(method.func_code, dict(method.func_globals, ROLE_CONTENT=0),
                            method.func_name, method.func_defaults, method.func_closure)
    catalogue = {}
    for gender in ('female', 'male'):
        catalogue[gender] = [dict(id=resource, path=data[0])
                             for resource, data, _ in ordinary(service, category, gender, 8)]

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
            brow = service.GetModifierByCategory(pilot, category)
            hair = service.GetModifierByCategory(pilot, 'hair')
            return dict(styles=[row.paperdollResourceID for row in data.modifiers if row.modifierLocationID == 20],
                        colors=[(row.colorID, row.colorNameA, row.colorNameBC) for row in data.colors],
                        luminance=dict(brow.mapL) if brow else {}, zones=dict(brow.mapZ) if brow else {},
                        browColors=list(brow.colorizeData) if brow else [],
                        hairColors=list(hair.colorizeData) if hair else [],
                        darkness=service.GetHairDarkness(pilot))

        original = snapshot()
        resource = cfg.paperdollResources.Get(444)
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
