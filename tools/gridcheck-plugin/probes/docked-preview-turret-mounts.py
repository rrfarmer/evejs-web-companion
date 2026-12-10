"""Measure standard and moon-harvester mounts in the native turret Preview."""
import blue
import evetypes
from inventorycommon.const import groupStructureMoonDrillingServiceModule
from eve.client.script.ui.shared.preview import PreviewWnd, TurretSceneContext


moon_types = sorted(type_id for type_id in evetypes.GetTypeIDsByGroup(groupStructureMoonDrillingServiceModule)
                    if evetypes.GetGraphicID(type_id) is not None and evetypes.IsPublished(type_id))
rows = []
try:
    for type_id in [483, 10678] + moon_types:
        title = evetypes.GetName(type_id)
        wnd = sm.GetService('preview').PreviewType(type_id, animate=False)
        for attempt in xrange(200):
            if wnd.title.text == title and wnd.subtitle.text:
                break
            blue.synchro.SleepWallclock(100)
        container = wnd.previewContainer
        if wnd.title.text != title or not isinstance(container.context, TurretSceneContext):
            raise RuntimeError('Turret Preview did not settle for %s' % type_id)
        model = next(obj for obj in container.sceneContainer.scene.objects if obj.turretSets)
        turret = model.turretSets[0]
        camera = container.sceneContainer.camera
        blue.synchro.SleepWallclock(350)
        mounts = dict((loc.name, [list(row) for row in loc.transform])
                      for loc in model.locators if loc.name.startswith(turret.locatorName))
        rows.append(dict(typeID=type_id, title=title, subtitle=wnd.subtitle.text, locator=turret.locatorName,
                         slot=turret.slotNumber, cutoff=turret.bottomClipHeight, display=turret.display,
                         visible=turret.visibleCount, mounts=mounts, bounds=list(turret.boundingSphere),
                         authoredGeometry=turret.geometryResPath, shader=turret.turretEffect.effectFilePath,
                         lookAt=list(camera.atPosition), eye=list(camera.eyePosition),
                         distance=camera.GetZoomDistance(), fov=container.sceneContainer.fov))
finally:
    PreviewWnd.CloseIfOpen()
result = dict(station=session.stationid, rows=rows, moonTypes=moon_types)
