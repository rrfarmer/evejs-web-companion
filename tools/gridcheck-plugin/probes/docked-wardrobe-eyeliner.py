"""Measure installed eyeliner controls controls and their native appearance rows."""
from types import FunctionType

import blue
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def measure():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable Arnon eyeliner fixture')
    pilot = session.charid
    service = sm.GetService('character')
    category = 'makeup/eyeliner'
    method = service.GetAvailableTypesByCategory.__func__
    ordinary = FunctionType(method.func_code, dict(method.func_globals, ROLE_CONTENT=0),
                            method.func_name, method.func_defaults, method.func_closure)
    catalogue = {}
    for gender in ('female', 'male'):
        styles = []
        for resource, data, _ in ordinary(service, category, gender, 8):
            installed = service.factory.CollectBuildData(gender, data[0])
            styles.append((resource, sorted(installed.GetColorVariations())))
        catalogue[gender] = dict(
            styles=sorted(styles),
            palette=[(name, rgb) for name, rgb, _ in service.GetAvailableColorsForCategory(category, gender, 8)[0]])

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
            return dict(styles=[row.paperdollResourceID for row in data.modifiers if row.modifierLocationID == 17],
                        rows=[dict(location=row.colorID, color=row.colorNameA, weight=row.weight, gloss=row.gloss)
                              for row in data.colors if row.colorID in (16, 124)],
                        luminance=dict(mod.mapL) if mod else {}, zones=dict(mod.mapZ) if mod else {},
                        colors=list(mod.colorizeData) if mod else [])

        original = snapshot()
        resource = cfg.paperdollResources.Get(170)
        mod = service.ApplyTypeToDoll(pilot, resource.resPath, doUpdate=False)
        name = 'brown'
        palette = mod.colorVariations[name]
        service.SetColorValueByCategory(pilot, category, (name, palette['colors'][0], palette), None, doUpdate=False)
        service.SetWeightByCategory(pilot, category, 0.35, doUpdate=False)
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
