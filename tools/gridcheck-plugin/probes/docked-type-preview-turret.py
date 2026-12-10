"""Measure native docked Preview drops for turret modules and cargo."""
import blue
import evetypes
import inventorycommon.const as invconst
from eve.client.script.ui.shared.preview import PreviewWnd, TurretSceneContext
from eve.common.script.sys.eveCfg import IsPreviewable
from utillib import KeyVal


def wait_for(predicate, message):
    for attempt in xrange(200):
        value = predicate()
        if value:
            return value
        blue.synchro.SleepWallclock(100)
    raise RuntimeError(message)


types = (483, 10678, 499)
if not session.stationid and not session.structureid:
    raise RuntimeError('Expected a docked native pilot')
rows = []
try:
    sm.GetService('preview').PreviewType(35832, animate=False)
    wnd = wait_for(PreviewWnd.GetIfOpen, 'Preview window unavailable')
    container = wnd.previewContainer
    wait_for(lambda: wnd.title.text == 'Astrahus' and wnd.subtitle.text, 'Astrahus preview did not settle')
    for type_id in types:
        name = evetypes.GetName(type_id)
        wnd.OnDropData(None, [KeyVal(typeID=type_id)])
        context = wait_for(lambda: isinstance(container.context, TurretSceneContext) and container.context.typeID == type_id
                           and container.context, 'Turret context did not load for %s' % name)
        wait_for(lambda: wnd.title.text == name and wnd.subtitle.text, 'Turret label missing for %s' % name)
        model = wait_for(lambda: next((obj for obj in getattr(container.sceneContainer.scene, 'objects', ())
                                      if getattr(obj, 'turretSets', ())), None),
                         'Turret preview model missing for %s' % name)
        turret = model.turretSets[0]
        rows.append(dict(typeID=type_id, name=name, group=evetypes.GetGroupID(type_id), scene=context.scenePath,
                         title=wnd.title.text, subtitle=wnd.subtitle.text if hasattr(wnd, 'subtitle') else None,
                         setCount=len(model.turretSets), locator=turret.locatorName, bounds=list(turret.boundingSphere),
                         center=list(model.boundingSphereCenter), radius=model.boundingSphereRadius,
                         lookAt=list(container.sceneContainer.camera.atPosition), fov=container.sceneContainer.fov,
                         near=container.sceneContainer.camera.maxZoom, far=container.sceneContainer.camera.minZoom))
finally:
    PreviewWnd.CloseIfOpen()

result = dict(station=session.stationid, pilot=session.charid, rows=rows, cargoPreview=IsPreviewable(34),
              turretGroups=sorted(invconst.turretModuleGroups))
