"""Measure installed accessory Preview camera targets in a docked session."""
import blue
import evetypes
from eve.client.script.ui.shared.preview import ApparelSceneContext, PreviewWnd

def ready(predicate):
    for attempt in xrange(200):
        value = predicate()
        if value:
            return value
        blue.synchro.SleepWallclock(100)
    raise RuntimeError('Accessory Preview did not load')

styles = ('accessories/glasses/goggles_01', 'accessories/masks/mask_cyberpunk_m01',
          'accessories/nostril')
rows = []
try:
    for style in styles:
        candidates = [(entry.resGender != 1, entry.typeID, entry.resPath) for entry in cfg.paperdollResources
                      if entry.typeID and entry.resPath.lower().startswith(style + '/')]
        if not candidates:
            continue
        _, type_id, resource = min(candidates)
        title = evetypes.GetName(type_id)
        sm.GetService('preview').PreviewType(type_id, animate=False)
        wnd = ready(PreviewWnd.GetIfOpen)
        ready(lambda: wnd.title.text == title and wnd.descCont.display)
        context = wnd.previewContainer.context
        if not isinstance(context, ApparelSceneContext):
            raise RuntimeError('Expected an apparel scene')
        scene = wnd.previewContainer.sceneContainer
        rows.append(dict(typeID=type_id, title=title, resource=resource, style=style,
                         target=list(scene.camera.atPosition), limits=list(scene.verticalPanLimits),
                         distance=scene.camera.GetZoomDistance()))
finally:
    PreviewWnd.CloseIfOpen()

result = dict(station=session.stationid, pilot=session.charid, rows=rows)
