"""Measure native menu entries on the title of non-ship Preview windows."""
import blue
import evetypes
from carbonui.control.contextMenu.menuDataFactory import CreateMenuDataFromRawTuples
from eve.client.script.ui.shared.preview import PreviewWnd


def observe(type_id):
    sm.GetService('preview').PreviewType(type_id, animate=False)
    for attempt in xrange(100):
        wnd = PreviewWnd.GetIfOpen()
        if wnd and wnd.typeID == type_id and wnd.title.text == evetypes.GetName(type_id):
            raw = wnd.title.GetMenu()
            menu = CreateMenuDataFromRawTuples(raw)
            return dict(typeID=type_id, title=wnd.title.text, entries=[
                dict(label=entry.GetText(), path=entry.GetLabelPath())
                for entry in menu.GetEntries() if entry and hasattr(entry, 'GetLabelPath')])
        blue.synchro.SleepWallclock(150)
    raise RuntimeError('Preview did not resolve for %s' % type_id)


try:
    rows = [observe(type_id) for type_id in (35832, 35833, 2464)]
finally:
    PreviewWnd.CloseIfOpen()

result = dict(station=session.stationid, rows=rows)
