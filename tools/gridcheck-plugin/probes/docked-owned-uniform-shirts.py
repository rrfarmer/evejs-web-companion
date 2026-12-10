"""Read ownership, geometry, maps, and layering for uniform shirts."""

from types import FunctionType

import blue
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def measure():
    pilot = session.charid
    station, model, race = 60015249, 'male', 4
    if pilot != 140000011 or session.stationid != station:
        raise RuntimeError('Start on the disposable uniform shirt fixture')
    selected = (974, 1049, 3557, 8258)
    service = sm.GetService('character')
    method = service.GetAvailableTypesByCategory.__func__
    ordinary = FunctionType(method.func_code, dict(method.func_globals, ROLE_CONTENT=0),
                            method.func_name, method.func_defaults, method.func_closure)
    sm.GetService('cc').ClearMyAvailabelTypeIDs()
    family = 'topouter/shirtmilm01/'
    registered = {row.paperdollResourceID: row for row in cfg.paperdollResources
                  if row.resPath.lower().startswith(family)}
    installed = {resource: row for resource, row in registered.iteritems()
                 if service.factory.GetItemType(row.resPath, gender=model) is not None}
    eligible = {resource: (types, item) for resource, types, item in ordinary(service, 'topouter', model, race)
                if resource in registered}
    if set(selected) != set(eligible):
        raise RuntimeError('Unexpected eligible uniform shirts: %r' % sorted(eligible))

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
                          'hands/', 'head/', 'hair/', 'accessories/chest/', 'dependants/sleeves', 'dependants/drape/')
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
            service.ApplyTypeToDoll(pilot, installed[resource].resPath, doUpdate=False)
            context.character.Update()
            context.character.WaitForUpdate()
            shirt = service.GetModifierByCategory(pilot, 'topouter')
            rendered = list(context.character.visualModel.meshes)
            manager = context.character.doll.buildDataManager
            samples.append(dict(style=resource, typePath=installed[resource].resPath, colorize=bool(shirt.colorize),
                                colors=list(shirt.GetColorizeData()), pattern=shirt.pattern, luminance=shirt.mapL.get('body'),
                                zones=shirt.mapZ.get('body'), normal=shirt.mapN.get('body'), diffuse=shirt.mapD.get('body'),
                                geometry=dict(shirt.meshGeometryResPaths), drawn=sum(mesh in rendered for mesh in shirt.meshes),
                                geometryAreas=[geometry_state(mesh) for mesh in shirt.meshes],
                                mask=shirt.mapMask.get('body'),
                                layers=layer_state(manager, rendered)))
        return dict(pilot=pilot, station=station, model=model, registered=len(registered),
                    missingType=sorted(set(registered) - set(installed)),
                    withoutItem=sorted(row.paperdollResourceID for row in registered.values() if row.typeID == -1),
                    eligible=sorted(eligible),
                    initial=initial, samples=samples)
    finally:
        PreviewCharacterWnd.CloseIfOpen()


result = measure()
