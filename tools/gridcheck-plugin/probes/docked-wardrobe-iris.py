"""Measure stock iris styles, color palettes and persisted row IDs on the native wardrobe fixture."""
from types import FunctionType

import blue
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def measure():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable Arnon iris fixture')
    pilot = session.charid
    service = sm.GetService('character')
    category = 'makeup/eyes'
    method = service.GetAvailableTypesByCategory.__func__
    ordinary = FunctionType(method.func_code, dict(method.func_globals, ROLE_CONTENT=0),
                            method.func_name, method.func_defaults, method.func_closure)
    catalogue = {}
    for gender in ('female', 'male'):
        styles = []
        for resource, data, type_id in ordinary(service, category, gender, 8):
            installed = service.factory.CollectBuildData(gender, data[0])
            styles.append(dict(resource=resource, path=data[0], colors=sorted(installed.GetColorVariations())))
        catalogue[gender] = sorted(styles, key=lambda row: row['resource'])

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
            rows = [dict(location=row.colorID, color=row.colorNameA) for row in data.colors if row.colorID in (7, 121)]
            eyes = service.GetModifierByCategory(pilot, category)
            return dict(style=next(row.paperdollResourceID for row in data.modifiers if row.modifierLocationID == 6),
                        rows=rows, luminance=dict(eyes.mapL), diffuse=dict(eyes.mapD),
                        zones=dict(eyes.mapZ), colors=list(eyes.colorizeData))

        def style_and_color(resource, name):
            row = cfg.paperdollResources.Get(resource)
            mod = service.ApplyTypeToDoll(pilot, row.resPath, doUpdate=False)
            palette = mod.colorVariations[name]
            service.SetColorValueByCategory(pilot, category, (name, palette['colors'][0], palette), None, doUpdate=False)
            context.character.Update()
            context.character.WaitForUpdate()
            return snapshot()

        original = snapshot()
        colored = style_and_color(199, 'hazel_abc')
        baked = style_and_color(362, 'hazel_abc')
        return dict(pilot=pilot, station=session.stationid, catalogue=catalogue, original=original, colored=colored, baked=baked)
    finally:
        PreviewCharacterWnd.CloseIfOpen()


result = measure()
