"""Measure the type and item nodes accepted by an existing native Preview."""
import blue
import evetypes
from eve.client.script.ui.shared.preview import PreviewWnd
from eve.common.script.sys.eveCfg import IsPreviewable
from utillib import KeyVal


def ready(type_id):
    for attempt in xrange(100):
        wnd = PreviewWnd.GetIfOpen()
        if wnd and wnd.typeID == type_id and wnd.title.text == evetypes.GetName(type_id):
            return wnd
        blue.synchro.SleepWallclock(120)
    raise RuntimeError('Preview did not load for %s' % type_id)


def contents(wnd):
    context = wnd.previewContainer.context
    return dict(typeID=wnd.typeID, title=wnd.title.text, context=type(context).__name__,
                itemID=getattr(context, 'itemID', None))


try:
    sm.GetService('preview').PreviewType(35832, animate=False)
    wnd = ready(35832)
    initial = contents(wnd)
    wnd.OnDropData(None, [KeyVal(typeID=35833), KeyVal(typeID=2464)])
    structure = contents(ready(35833))
    wnd.OnDropData(None, [KeyVal(item=KeyVal(typeID=2464, itemID=99000000014881))])
    drone = contents(ready(2464))
    wnd.OnDropData(None, [KeyVal(typeID=648)])
    ship = contents(ready(648))
    try:
        wnd.OnDropData(None, [KeyVal(typeID=34)])
        refused = None
    except UserError as error:
        refused = error.msg
    after = contents(wnd)
    reused = PreviewWnd.GetIfOpen() is wnd
finally:
    PreviewWnd.CloseIfOpen()

result = dict(station=session.stationid, initial=initial, structure=structure, drone=drone, ship=ship,
              refused=refused, after=after, reused=reused,
              rules={type_id: IsPreviewable(type_id) for type_id in (35832, 35833, 2464, 648, 34)})
