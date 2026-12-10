"""Read owned long jackets and its native geometry, maps, and layering."""

from types import FunctionType

import blue
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def measure():
    fixtures = {
     140000006: (60012607, 'female', 1, (14863, 14871, 14895)),
     140000011: (60015249, 'male', 4, (14950, 15547, 16113))}
    pilot = session.charid
    if pilot not in fixtures or session.stationid != fixtures[pilot][0]:
        raise RuntimeError('Start on a disposable long jackets fixture')
    station, model, race, selected = fixtures[pilot]
    service = sm.GetService('character')
    method = service.GetAvailableTypesByCategory.__func__
    ordinary = FunctionType(method.func_code, dict(method.func_globals, ROLE_CONTENT=0),
                            method.func_name, method.func_defaults, method.func_closure)
    sm.GetService('cc').ClearMyAvailabelTypeIDs()
    family = 'outer/jacketal%s01/' % ('f_' if model == 'female' else 'm')
    registered = {row.paperdollResourceID: row for row in cfg.paperdollResources
                  if row.resPath.lower().startswith(family)}
    eligible = {resource: (types, item) for resource, types, item in ordinary(service, 'outer', model, race)
                if resource in registered}
    if set(selected) != set(eligible):
        raise RuntimeError('Unexpected eligible long jackets: %r' % sorted(eligible))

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
        def layer_state(manager, rendered):
            return [dict(path=layer.respath, weight=layer.weight, drawn=sum(mesh in rendered for mesh in layer.meshes))
                    for layer in manager.GetModifiersAsList(showHidden=True)
                    if layer.respath.startswith(('topinner/', 'topmiddle/', 'bottomouter/', 'bottominner/', 'feet/', 'hands/', 'head/', 'hair/', 'accessories/masks/', 'dependants/sleeves', 'dependants/drape/'))]
        initial = layer_state(context.character.doll.buildDataManager, list(context.character.visualModel.meshes))
        for resource in sorted(registered):
            service.ApplyTypeToDoll(pilot, registered[resource].resPath, doUpdate=False)
            context.character.Update()
            context.character.WaitForUpdate()
            jacket = service.GetModifierByCategory(pilot, 'outer')
            rendered = list(context.character.visualModel.meshes)
            manager = context.character.doll.buildDataManager
            samples.append(dict(style=resource, typePath=registered[resource].resPath, colorize=bool(jacket.colorize),
                                colors=list(jacket.GetColorizeData()), luminance=jacket.mapL.get('body'),
                                zones=jacket.mapZ.get('body'), normal=jacket.mapN.get('body'), diffuse=jacket.mapD.get('body'),
                                geometry=dict(jacket.meshGeometryResPaths), drawn=sum(mesh in rendered for mesh in jacket.meshes),
                                pattern=jacket.pattern, patternData=list(jacket.patternData),
                                layers=layer_state(manager, rendered)))
        withoutLegwear = None
        if model == 'female':
            service.ApplyItemToDoll(pilot, 'bottomouter', None, removeFirst=True, doUpdate=False)
            context.character.Update()
            context.character.WaitForUpdate()
            withoutLegwear = layer_state(context.character.doll.buildDataManager, list(context.character.visualModel.meshes))
        return dict(pilot=pilot, station=station, model=model, registered=len(registered),
                    withoutItem=sorted(row.paperdollResourceID for row in registered.values() if row.typeID == -1),
                    eligible=sorted(eligible),
                    initial=initial, withoutLegwear=withoutLegwear, samples=samples)
    finally:
        PreviewCharacterWnd.CloseIfOpen()


result = measure()
