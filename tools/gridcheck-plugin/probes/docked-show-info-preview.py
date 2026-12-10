"""Measure which native Show Info icons open Preview."""
import blue
import evetypes
from eve.client.script.ui.shared.preview import PreviewWnd


def wait_for(predicate, message):
    for attempt in xrange(200):
        value = predicate()
        if value:
            return value
        blue.synchro.SleepWallclock(100)
    raise RuntimeError(message)


rows = []
preview = None
try:
    for type_id in (35832, 4061, 483, 34):
        title = evetypes.GetName(type_id)
        info = sm.GetService('info').ShowInfo(type_id, new=1)
        try:
            target = wait_for(lambda: info.info_content.type_id == type_id and not info.isLoading and info.info_content.mainiconparent,
                              'Native Show Info icon not ready')
            clickable = bool(target.OnClick)
            if clickable:
                handler = target.OnClick
                if isinstance(handler, tuple):
                    handler[0](*handler[1:])
                else:
                    handler()
                wnd = wait_for(lambda: PreviewWnd.GetIfOpen() and PreviewWnd.GetIfOpen().title.text == title and PreviewWnd.GetIfOpen(),
                               'Native icon did not load Preview')
                if preview is not None and wnd is not preview:
                    raise RuntimeError('Preview window was replaced')
                preview = wnd
            rows.append(dict(typeID=type_id, title=title, clickable=clickable, cursor=target.cursor,
                             activePreview=preview.typeID if preview else None))
        finally:
            info.Close()
finally:
    PreviewWnd.CloseIfOpen()

result = dict(pilot=session.charid, station=session.stationid, rows=rows)
