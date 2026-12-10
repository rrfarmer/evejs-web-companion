"""Read ownership, geometry, maps, and layering for jacketclm01 outerwear."""

from types import FunctionType

import blue
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def measure():
    pilot = session.charid
    station, model, race = 60015249, 'male', 4
    if pilot != 140000011 or session.stationid != station:
        raise RuntimeError('Start on the disposable jacketclm01 fixture')
    selected = (14962, 14966, 14969, 15540)
    service = sm.GetService('character')
    method = service.GetAvailableTypesByCategory.__func__
    ordinary = FunctionType(method.func_code, dict(method.func_globals, ROLE_CONTENT=0),
                            method.func_name, method.func_defaults, method.func_closure)
    sm.GetService('cc').ClearMyAvailabelTypeIDs()
    family = 'outer/jacketclm01/'
    registered = {row.paperdollResourceID: row for row in cfg.paperdollResources
                  if row.resPath.lower().startswith(family)}
    installed = {resource: row for resource, row in registered.iteritems()
                 if service.factory.GetItemType(row.resPath, gender=model) is not None}
    eligible = {resource: (types, item) for resource, types, item in ordinary(service, 'outer', model, race)
                if resource in registered}
    if set(selected) != set(eligible):
        raise RuntimeError('Unexpected eligible jacketclm01 outerwear: %r' % sorted(eligible))

    window = PreviewCharacterWnd.Open(charID=pilot)
    try:
        for _ in range(120):
            context = window.previewContainer.context
            if getattr(context, 'character', None) and getattr(context, 'boundingBox', None):
                break
            blue.pyos.synchro.SleepWallclock(200)
        else:
            raise RuntimeError('No completed native preview')

        def layer_state(manager, rendered):
            categories = ('topinner/', 'topunderwear/', 'topmiddle/', 'topouter/', 'bottomouter/', 'feet/',
                          'hands/', 'head/', 'hair/', 'accessories/chest/', 'dependants/sleeves', 'dependants/drape/', 'dependants/collar/')
            return [dict(path=layer.respath, weight=layer.weight, drawn=sum(mesh in rendered for mesh in layer.meshes))
                    for layer in manager.GetModifiersAsList(showHidden=True)
                    if layer.respath.startswith(categories)]

        def geometry_state(mesh):
            geometry = mesh.geometry
            count = geometry.GetMeshCount() if geometry and geometry.isGood else 0
            return dict(index=mesh.meshIndex, available=count,
                        areas=geometry.GetMeshAreaCount(mesh.meshIndex) if 0 <= mesh.meshIndex < count else 0)

        samples = []
        initial = layer_state(context.character.doll.buildDataManager, list(context.character.visualModel.meshes))
        for resource in sorted(installed):
            service.ApplyTypeToDoll(pilot, cfg.paperdollResources.Get(77).resPath, doUpdate=False)
            service.ApplyTypeToDoll(pilot, installed[resource].resPath, doUpdate=False)
            context.character.Update()
            context.character.WaitForUpdate()
            jacket = service.GetModifierByCategory(pilot, 'outer')
            rendered = list(context.character.visualModel.meshes)
            manager = context.character.doll.buildDataManager
            collar = next((layer for layer in manager.GetModifiersAsList(showHidden=True)
                           if layer.respath == 'dependants/collar/small'), None)
            samples.append(dict(style=resource, typePath=installed[resource].resPath, colorize=bool(jacket.colorize),
                                colors=list(jacket.GetColorizeData()), pattern=jacket.pattern, patternData=list(jacket.patternData), luminance=jacket.mapL.get('body'),
                                zones=jacket.mapZ.get('body'), normal=jacket.mapN.get('body'), diffuse=jacket.mapD.get('body'),
                                geometry=dict(jacket.meshGeometryResPaths), drawn=sum(mesh in rendered for mesh in jacket.meshes),
                                geometryAreas=[geometry_state(mesh) for mesh in jacket.meshes],
                                collarAreas=[geometry_state(mesh) for mesh in collar.meshes] if collar else [],
                                mask=jacket.mapMask.get('body'),
                                layers=layer_state(manager, rendered)))
        return dict(pilot=pilot, station=station, model=model, registered=len(registered),
                    missingType=sorted(set(registered) - set(installed)),
                    withoutItem=sorted(row.paperdollResourceID for row in registered.values() if row.typeID == -1),
                    eligible=sorted(eligible),
                    initial=initial, samples=samples)
    finally:
        PreviewCharacterWnd.CloseIfOpen()


result = measure()
