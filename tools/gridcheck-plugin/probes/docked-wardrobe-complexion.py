"""Measure the bloodline complexion picker and its native paper-doll rows."""
from types import FunctionType

import blue
from charactercreator.const import SKINTYPECOLORS, SKINTYPE_TO_BLOODLINE
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def measure():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable Arnon complexion fixture')
    pilot = session.charid
    info = sm.RemoteSvc('charMgr').GetPublicInfo(pilot)
    bloodline = info.bloodlineID
    service = sm.GetService('character')
    category = 'skintype'
    skin_category = 'skintone'
    method = service.GetAvailableTypesByCategory.__func__
    ordinary = FunctionType(method.func_code, dict(method.func_globals, ROLE_CONTENT=0),
                            method.func_name, method.func_defaults, method.func_closure)
    catalogue = {}
    for gender in ('female', 'male'):
        catalogue[gender] = [dict(id=resource, path=data[0], color=data[2], swatch=SKINTYPECOLORS[data[2]])
                             for resource, data, _ in ordinary(service, category, gender, 8)
                             if SKINTYPE_TO_BLOODLINE.get(data[0]) == bloodline and data[2] in SKINTYPECOLORS]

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
            skin = service.GetModifierByCategory(pilot, category)
            return dict(styles=[row.paperdollResourceID for row in data.modifiers if row.modifierLocationID == 131],
                        colors=[(row.colorID, row.colorNameA) for row in data.colors if row.colorID in (5, 133)],
                        palette=list(skin.colorizeData) if skin else [],
                        luminance=dict(skin.mapL) if skin else {}, zones=dict(skin.mapZ) if skin else {},
                        specular=dict(skin.mapSRG) if skin else {}, weight=skin.weight if skin else None)

        original = snapshot()
        choice = next(row for row in catalogue['female'] if row['color'] == 'c10')
        service.ApplyItemToDoll(pilot, skin_category, None, removeFirst=True, doUpdate=False)
        service.characterMetadata[pilot].typeColors.pop(skin_category, None)
        resource = cfg.paperdollResources.Get(choice['id'])
        service.ApplyTypeToDoll(pilot, resource.resPath, doUpdate=False)
        context.character.Update()
        context.character.WaitForUpdate()
        return dict(pilot=pilot, station=session.stationid, bloodline=bloodline, catalogue=catalogue,
                    original=original, edited=snapshot())
    finally:
        PreviewCharacterWnd.CloseIfOpen()


result = measure()
