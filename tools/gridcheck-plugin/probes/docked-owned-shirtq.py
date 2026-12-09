"""Read owned shirtq choices and their native palette, maps and garment fit."""

from types import FunctionType

import blue
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def measure():
    fixtures = {
     140000006: (60012607, 'female', 1, (953, 15758, 16646)),
     140000011: (60015249, 'male', 4, (946, 15749, 16647))}
    pilot = session.charid
    if pilot not in fixtures or session.stationid != fixtures[pilot][0]:
        raise RuntimeError('Start on a disposable shirtq wardrobe fixture')
    station, model, race, selected = fixtures[pilot]
    service = sm.GetService('character')
    method = service.GetAvailableTypesByCategory.__func__
    ordinary = FunctionType(method.func_code, dict(method.func_globals, ROLE_CONTENT=0),
                            method.func_name, method.func_defaults, method.func_closure)
    sm.GetService('cc').ClearMyAvailabelTypeIDs()
    family = 'topmiddle/shirtq%s01/' % model[0]
    registered = {row.paperdollResourceID: row for row in cfg.paperdollResources
                  if row.resPath.lower().startswith(family)}
    eligible = {resource: (types, item) for resource, types, item in ordinary(service, 'topmiddle', model, race)
                if resource in registered}
    if not set(selected).issubset(eligible):
        raise RuntimeError('Missing owned shirtq samples: %r' % sorted(eligible))

    window = PreviewCharacterWnd.Open(charID=pilot)
    try:
        for _ in range(120):
            context = window.previewContainer.context
            if getattr(context, 'character', None) and getattr(context, 'boundingBox', None):
                break
            blue.pyos.synchro.SleepWallclock(200)
        else:
            raise RuntimeError('No completed native preview')

        samples = []
        for resource in selected:
            service.ApplyTypeToDoll(pilot, registered[resource].resPath, doUpdate=False)
            context.character.Update()
            context.character.WaitForUpdate()
            shirt = service.GetModifierByCategory(pilot, 'topmiddle')
            rendered = list(context.character.visualModel.meshes)
            manager = context.character.doll.buildDataManager
            parts = [dict(path=layer.respath, weight=layer.weight, drawn=sum(mesh in rendered for mesh in layer.meshes))
                     for layer in manager.GetModifiersAsList(showHidden=True)
                     if layer.respath.startswith(('dependants/sleevesupper/', 'dependants/sleeveslower/', 'dependants/drape/'))]
            samples.append(dict(style=resource, typePath=registered[resource].resPath, colorize=bool(shirt.colorize),
                                colors=list(shirt.GetColorizeData()), luminance=shirt.mapL.get('body'),
                                zones=shirt.mapZ.get('body'), normal=shirt.mapN.get('body'), parts=parts))
        return dict(pilot=pilot, station=station, model=model, registered=len(registered), eligible=sorted(eligible),
                    samples=samples)
    finally:
        PreviewCharacterWnd.CloseIfOpen()


result = measure()
