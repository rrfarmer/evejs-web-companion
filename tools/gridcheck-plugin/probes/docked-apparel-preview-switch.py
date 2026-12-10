"""Observe the camera when a docked Preview receives the same or a different apparel item."""
import blue
import evetypes
from eve.client.script.ui.shared.preview import PreviewWnd
from utillib import KeyVal

def wait_for_title(wnd, type_id):
    title = evetypes.GetName(type_id)
    for attempt in xrange(200):
        if wnd.title.text == title and wnd.descCont.display:
            return
        blue.synchro.SleepWallclock(100)
    raise RuntimeError('Preview did not load type %s' % type_id)

def measure(wnd):
    camera = wnd.previewContainer.sceneContainer.camera
    return dict(eye=list(camera.eyePosition), target=list(camera.atPosition),
                distance=camera.GetZoomDistance(), zoom=camera.GetZoomLinear(),
                yaw=camera.GetYaw(), pitch=camera.GetPitch())

goggles, mask = 3958, 63135
try:
    wnd = sm.GetService('preview').PreviewType(goggles)
    wait_for_title(wnd, goggles)
    blue.synchro.SleepWallclock(2500)
    initial = measure(wnd)
    scene = wnd.previewContainer.sceneContainer
    scene.OrbitParent(110, 50)
    scene.camera.SetZoomLinear(0.24)
    scene.verticalPan = scene.verticalPanLimits[1]
    blue.synchro.SleepWallclock(350)
    moved = measure(wnd)
    wnd.OnDropData(None, [KeyVal(typeID=goggles)])
    blue.synchro.SleepWallclock(750)
    repeated = measure(wnd)
    wnd.OnDropData(None, [KeyVal(typeID=mask)])
    wait_for_title(wnd, mask)
    blue.synchro.SleepWallclock(2500)
    switched = measure(wnd)
    same_window = wnd is PreviewWnd.GetIfOpen()
finally:
    PreviewWnd.CloseIfOpen()

result = dict(station=session.stationid, initial=initial, moved=moved, repeated=repeated,
              switched=switched, sameWindow=same_window)
