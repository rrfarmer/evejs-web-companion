"""Measure the native non-ship Preview title and model dimensions."""
import blue
import evetypes
from eve.client.script.ui.shared.preview import PreviewWnd


def inspect_preview(type_id):
    sm.GetService('preview').PreviewType(type_id, animate=False)
    for attempt in xrange(100):
        wnd = PreviewWnd.GetIfOpen()
        if wnd and wnd.typeID == type_id and wnd.title.text == evetypes.GetName(type_id) and wnd.subtitle.text:
            model = wnd.previewContainer.sceneContainer.scene.objects[0]
            return dict(typeID=type_id, title=wnd.title.text, subtitle=wnd.subtitle.text,
                        group=evetypes.GetGroupName(type_id), raceID=evetypes.GetRaceID(type_id),
                        diameter=round(model.GetBoundingSphereRadius() * 2, 0))
        blue.synchro.SleepWallclock(150)
    raise RuntimeError('Preview did not resolve for %s' % type_id)


try:
    rows = [inspect_preview(type_id) for type_id in (35832, 35833, 2464)]
finally:
    PreviewWnd.CloseIfOpen()

result = dict(station=session.stationid, rows=rows)
