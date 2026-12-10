"""Measure the native turret Preview carrier and its material inputs."""
import blue
import evetypes
from eve.client.script.ui.shared.preview import PreviewWnd, TurretSceneContext


def wait_for(predicate):
    for attempt in xrange(180):
        value = predicate()
        if value:
            return value
        blue.synchro.SleepWallclock(100)
    raise RuntimeError('Native turret Preview did not settle')


rows = []
try:
    for type_id in (483, 10678):
        title = evetypes.GetName(type_id)
        wnd = sm.GetService('preview').PreviewType(type_id, animate=False)
        wait_for(lambda: wnd.title.text == title and wnd.subtitle.text)
        container = wnd.previewContainer
        if not isinstance(container.context, TurretSceneContext):
            raise RuntimeError('Expected TurretSceneContext')
        model = next(obj for obj in container.sceneContainer.scene.objects if obj.turretSets)
        layers = []
        for child in model.children:
            for blend, areas in (('transparent', child.mesh.transparentAreas), ('additive', child.mesh.additiveAreas)):
                for area in areas:
                    effect = area.effect
                    layers.append(dict(name=area.name, blend=blend, scaling=list(child.scaling),
                                       rotation=list(child.rotation), geometry=child.mesh.geometryResPath,
                                       shader=effect.effectFilePath,
                                       parameters={name: list(value) for name, value in effect.constParameters},
                                       textures={p.name: p.resourcePath for p in effect.resources}))
        turret = model.turretSets[0]
        rows.append(dict(typeID=type_id, title=title, subtitle=wnd.subtitle.text, carrier=model.name, layers=layers,
                         locators=[loc.name for loc in model.locators], locator=turret.locatorName,
                         slot=turret.slotNumber, clipHeight=turret.bottomClipHeight,
                         lookAt=list(container.sceneContainer.camera.atPosition)))
finally:
    PreviewWnd.CloseIfOpen()
result = dict(station=session.stationid, rows=rows)
