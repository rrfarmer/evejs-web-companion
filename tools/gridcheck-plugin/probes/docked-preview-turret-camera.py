"""Measure the native turret Preview entry and repeated-item camera behavior."""
import blue
import evetypes
from eve.client.script.ui.shared.preview import PreviewWnd, TurretSceneContext


def camera_sample(container):
    camera = container.camera
    return dict(yaw=camera.GetYaw(), pitch=camera.GetPitch(), zoom=camera.GetZoomLinear(),
                distance=camera.GetZoomDistance(), eye=list(camera.eyePosition), target=list(camera.atPosition),
                near=camera.maxZoom, far=camera.minZoom, fov=container.fov)


def enter(type_id):
    title = evetypes.GetName(type_id)
    wnd = sm.GetService('preview').PreviewType(type_id)
    for attempt in xrange(300):
        context = wnd.previewContainer.context
        if isinstance(context, TurretSceneContext) and context.typeID == type_id and wnd.title.text == title:
            break
        blue.synchro.SleepWallclock(10)
    else:
        raise RuntimeError('Turret Preview did not settle for %s' % type_id)
    return wnd.previewContainer.sceneContainer


rows = []
try:
    for type_id in (483, 10678):
        scene = enter(type_id)
        start = camera_sample(scene)
        blue.synchro.SleepWallclock(900)
        moving = camera_sample(scene)
        for attempt in xrange(100):
            if abs(scene.camera.GetZoomLinear() - 0.5) < 0.00001:
                break
            blue.synchro.SleepWallclock(50)
        else:
            raise RuntimeError('Turret entry did not settle for %s' % type_id)
        settled = camera_sample(scene)
        rows.append(dict(typeID=type_id, start=start, moving=moving, settled=settled))
    scene.camera.StopUpdateThreads()
    scene.camera.SetYaw(3.6)
    scene.camera.SetPitch(1.2)
    scene.SetZoom(0.72)
    blue.synchro.SleepWallclock(200)
    before_repeat = camera_sample(scene)
    scene = enter(10678)
    blue.synchro.SleepWallclock(250)
    after_repeat = camera_sample(scene)
finally:
    PreviewWnd.CloseIfOpen()
result = dict(station=session.stationid, rows=rows, beforeRepeat=before_repeat, afterRepeat=after_repeat)
