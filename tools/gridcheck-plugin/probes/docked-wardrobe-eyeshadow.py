"""Measure installed eyeshadow palettes and their native appearance rows."""
from types import FunctionType

import blue
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def measure():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable Arnon eyeshadow fixture')
    pilot = session.charid
    service = sm.GetService('character')
    category = 'makeup/eyeshadow'
    method = service.GetAvailableTypesByCategory.__func__
    ordinary = FunctionType(method.func_code, dict(method.func_globals, ROLE_CONTENT=0),
                            method.func_name, method.func_defaults, method.func_closure)
    catalogue = {}
    for gender_id, gender in enumerate(('female', 'male')):
        styles = sorted((resource, service.factory.CollectBuildData(gender, data[0]).metaData.numColorAreas)
                        for resource, data, _ in ordinary(service, category, gender, 8))
        primary, secondary = service.GetAvailableColorsForCategory(category, gender_id, 8)
        catalogue[gender] = dict(styles=styles, primary=[name.lower() for name, _, _ in primary],
                                 secondary=[name.lower() for name, _, _ in secondary])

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
            return dict(styles=[row.paperdollResourceID for row in data.modifiers if row.modifierLocationID == 9],
                        areas=mod.metaData.numColorAreas if mod else 0,
                        rows=[dict(location=row.colorID, color=row.colorNameA, secondary=row.colorNameBC, weight=row.weight, gloss=row.gloss)
                              for row in data.colors if row.colorID in (10, 115)],
                        luminance=dict(mod.mapL) if mod else {}, zones=dict(mod.mapZ) if mod else {},
                        colors=list(mod.colorizeData) if mod else [])

        original = snapshot()
        resource = cfg.paperdollResources.Get(355)
        service.ApplyTypeToDoll(pilot, resource.resPath, doUpdate=False)
        colors_a, colors_bc = service.GetAvailableColorsForCategory(category, 0, 8)
        primary = next(entry for entry in colors_a if entry[0].lower() == 'pink_a')
        secondary = next(entry for entry in colors_bc if entry[0].lower() == 'green_bc')
        service.SetColorValueByCategory(pilot, category, primary, secondary, doUpdate=False)
        service.SetWeightByCategory(pilot, category, 0.35, doUpdate=False)
        context.character.Update()
        context.character.WaitForUpdate()
        edited = snapshot()
        single = cfg.paperdollResources.Get(454)
        service.ApplyTypeToDoll(pilot, single.resPath, doUpdate=False)
        service.SetColorValueByCategory(pilot, category, primary, None, doUpdate=False)
        service.SetWeightByCategory(pilot, category, 0.4, doUpdate=False)
        context.character.Update()
        context.character.WaitForUpdate()
        single_area = snapshot()
        service.ApplyItemToDoll(pilot, category, None, removeFirst=True, doUpdate=False)
        context.character.Update()
        context.character.WaitForUpdate()
        return dict(pilot=pilot, station=session.stationid, catalogue=catalogue, original=original,
                    edited=edited, single=single_area, removed=snapshot())
    finally:
        PreviewCharacterWnd.CloseIfOpen()


result = measure()
