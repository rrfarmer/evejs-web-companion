"""Measure docked apparel Preview size limits and retail scar item availability."""
import blue
import evetypes
from eve.client.script.ui.shared.preview import ApparelSceneContext, PreviewWnd
from inventorycommon.const import groupApparelScars
from utillib import KeyVal


def wait_for(predicate, message):
    for attempt in xrange(200):
        value = predicate()
        if value:
            return value
        blue.synchro.SleepWallclock(100)
    raise RuntimeError(message)


def measure(wnd):
    return dict(size=[wnd.width, wnd.height], minimum=list(wnd.minsize), maximum=list(wnd.maxsize))


scars = sorted(evetypes.GetTypeIDsByGroup(groupApparelScars))
resources = [row for row in cfg.paperdollResources if row.resPath.lower().startswith('scars/head/')]
linked = sorted(set(row.typeID for row in resources if row.typeID))
try:
    sm.GetService('preview').PreviewType(35832, animate=False)
    wnd = wait_for(PreviewWnd.GetIfOpen, 'No native Preview')
    wait_for(lambda: wnd.title.text == 'Astrahus' and wnd.subtitle.text, 'Astrahus not ready')
    wnd.width = 900
    wnd.height = 350
    wnd.RegisterPositionAndSize()
    space = measure(wnd)
    wnd.OnDropData(None, [KeyVal(typeID=4061)])
    wait_for(lambda: wnd.title.text == evetypes.GetName(4061) and wnd.descCont.display, 'Apparel Preview did not open')
    if not isinstance(wnd.previewContainer.context, ApparelSceneContext):
        raise RuntimeError('Expected mannequin')
    apparel = measure(wnd)
    wnd.width = 400
    wnd.RegisterPositionAndSize()
    wnd.OnDropData(None, [KeyVal(typeID=35832)])
    wait_for(lambda: wnd.title.text == 'Astrahus' and wnd.subtitle.text, 'Space Preview did not return')
    returned = measure(wnd)
finally:
    PreviewWnd.CloseIfOpen()

result = dict(pilot=session.charid, station=session.stationid, space=space, apparel=apparel, returned=returned,
              scarTypes=scars, publishedScars=[type_id for type_id in scars if evetypes.IsPublished(type_id)],
              scarResources=len(resources), linkedScars=linked)
