"""Measure installed and owned T-shirts and their native layered outfit preview."""

from types import FunctionType

import blue
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def measure():
    fixture = {140000006: (60012607, 'female', 1, 2200), 140000011: (60015249, 'male', 4, 2203)}
    if session.charid not in fixture or session.stationid != fixture[session.charid][0]:
        raise RuntimeError('Start on a disposable T-shirt wardrobe fixture')
    pilot = session.charid
    station, model, race, selected = fixture[pilot]
    service = sm.GetService('character')
    method = service.GetAvailableTypesByCategory.__func__
    ordinary = FunctionType(method.func_code, dict(method.func_globals, ROLE_CONTENT=0),
                            method.func_name, method.func_defaults, method.func_closure)
    sm.GetService('cc').ClearMyAvailabelTypeIDs()
    family = 'topmiddle/tshirt%s01/' % model[0]
    registered = {row.paperdollResourceID: row for row in cfg.paperdollResources
                  if row.resPath.lower().startswith(family)}
    choices = {resource: (types, item) for resource, types, item in ordinary(service, 'topmiddle', model, race)
               if resource in registered}
    if selected not in choices:
        raise RuntimeError('No native owned Aurora T-shirt: %r' % choices)

    window = PreviewCharacterWnd.Open(charID=pilot)
    try:
        for _ in range(120):
            context = window.previewContainer.context
            if getattr(context, 'character', None) and getattr(context, 'boundingBox', None):
                break
            blue.pyos.synchro.SleepWallclock(200)
        else:
            raise RuntimeError('No completed native preview')
        service.ApplyTypeToDoll(pilot, registered[selected].resPath, doUpdate=False)
        context.character.Update()
        context.character.WaitForUpdate()
        active = service.GetCharacterAppearanceInfo(pilot)
        shirt = service.GetModifierByCategory(pilot, 'topmiddle')
        manager = context.character.doll.buildDataManager
        rendered = list(context.character.visualModel.meshes)
        parts = []
        for layer in manager.GetModifiersAsList(showHidden=True):
            if layer.respath.startswith(('dependants/sleevesupper/', 'dependants/sleeveslower/', 'dependants/drape/')):
                parts.append(dict(path=layer.respath, weight=layer.weight, drawn=sum(mesh in rendered for mesh in layer.meshes)))
        return dict(pilot=pilot, station=station, model=model, registered=len(registered), eligible=sorted(choices),
                    style=selected, typePath=registered[selected].resPath, mapD=shirt.mapD.get('body'), normal=shirt.mapN.get('body'),
                    specular=shirt.mapSRG.get('body'), parts=parts,
                    shirtRows=[(row.modifierLocationID, row.paperdollResourceID) for row in active.modifiers
                               if row.paperdollResourceID == selected])
    finally:
        PreviewCharacterWnd.CloseIfOpen()


result = measure()
