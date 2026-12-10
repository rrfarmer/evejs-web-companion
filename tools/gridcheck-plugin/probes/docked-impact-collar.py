"""Measure the native small collar and jacket render areas on the Perimeter fixture."""

import blue
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def measure():
    pilot = session.charid
    if pilot != 140000011 or session.stationid != 60015249:
        raise RuntimeError('Start on the disposable Perimeter collar fixture')
    window = PreviewCharacterWnd.Open(charID=pilot)
    try:
        for _ in range(120):
            context = window.previewContainer.context
            if getattr(context, 'character', None) and getattr(context, 'boundingBox', None):
                break
            blue.pyos.synchro.SleepWallclock(200)
        else:
            raise RuntimeError('No completed native preview')

        service = sm.GetService('character')
        manager = context.character.doll.buildDataManager

        def update():
            context.character.Update()
            context.character.WaitForUpdate()

        def measure_areas(path):
            modifier = next((layer for layer in manager.GetModifiersAsList(showHidden=True)
                             if layer.respath == path), None)
            if modifier is None:
                return []
            rendered = list(context.character.visualModel.meshes)
            records = []
            for mesh in modifier.meshes:
                geometry = mesh.geometry
                count = geometry.GetMeshCount() if geometry and geometry.isGood else 0
                if not 0 <= mesh.meshIndex < count:
                    continue
                for kind, areas in (('opaque', mesh.opaqueAreas), ('decal', mesh.decalAreas),
                                    ('transparent', mesh.transparentAreas)):
                    for area in areas:
                        fx = area.effect
                        if fx is None:
                            continue
                        params = {param.name: param.value for param in fx.parameters
                                  if param.name in ('DecalClip', 'TransformUV0', 'CutMaskInfluence', 'Material2LibraryID')}
                        textures = sorted(resource.name for resource in fx.resources)
                        records.append(dict(area=area.name, kind=kind, meshIndex=mesh.meshIndex, areaIndex=area.index,
                                            areas=geometry.GetMeshAreaCount(mesh.meshIndex), rendered=mesh in rendered,
                                            source=mesh.geometryResPath, effect=fx.name, effectPath=fx.effectFilePath,
                                            params=params, textures=textures))
            return records

        service.ApplyItemToDoll(pilot, 'outer', None, removeFirst=True, doUpdate=False)
        update()
        collar = 'dependants/collar/small'
        without = measure_areas(collar)
        samples = []
        for style in (14962, 14969):
            row = cfg.paperdollResources.Get(style)
            service.ApplyTypeToDoll(pilot, row.resPath, doUpdate=False)
            update()
            samples.append(dict(style=style, collar=measure_areas(collar), jacket=measure_areas('outer/jacketclm01')))
            service.ApplyItemToDoll(pilot, 'outer', None, removeFirst=True, doUpdate=False)
            update()
        return dict(pilot=pilot, station=session.stationid, without=without, samples=samples)
    finally:
        PreviewCharacterWnd.CloseIfOpen()


result = measure()
