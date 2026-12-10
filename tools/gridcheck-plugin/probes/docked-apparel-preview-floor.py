"""Measure the authored floor and shadows in the docked apparel Preview scene."""
import blue
import trinity
from charactercreator import const
from eve.client.script.ui.shared.preview import ApparelSceneContext, PreviewWnd

def describe_mesh(mesh):
    areas = []
    for kind in ('opaqueAreas', 'decalAreas', 'transparentAreas'):
        for area in getattr(mesh, kind, ()):
            effect = area.effect
            areas.append(dict(kind=kind, name=area.name, effect=getattr(effect, 'effectFilePath', None),
                              maps={item.name: item.resourcePath for item in getattr(effect, 'resources', ())
                                    if getattr(item, 'resourcePath', '')}))
    return dict(name=mesh.name, geometry=getattr(mesh, 'geometryResPath', None), areas=areas)

try:
    wnd = sm.GetService('preview').PreviewType(4061, animate=False)
    for attempt in xrange(200):
        if wnd.title.text and wnd.descCont.display:
            break
        blue.synchro.SleepWallclock(100)
    context = wnd.previewContainer.context
    if not isinstance(context, ApparelSceneContext):
        raise RuntimeError('Expected apparel mannequin')
    scene = wnd.previewContainer.sceneContainer.scene
    floor = scene.dynamics[-1]
    placeable_path = floor.placeableResPath
    model = trinity.Load(placeable_path).visualModel
    data = dict(station=session.stationid, title=wnd.title.text, resource=const.CUSTOMIZATION_FLOOR,
                shadows=scene.renderShadows, shadowSize=scene.shadowSize, dynamicCount=len(scene.dynamics),
                floorType=type(floor).__name__, placeable=placeable_path,
                meshes=[describe_mesh(mesh) for mesh in model.meshes])
finally:
    PreviewWnd.CloseIfOpen()

result = data
