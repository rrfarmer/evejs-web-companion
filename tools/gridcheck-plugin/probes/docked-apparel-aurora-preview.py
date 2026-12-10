"""Measure the three male Aurora apparel items with spaces in their installed type paths."""
import blue
import evetypes
from eve.client.script.ui.shared.preview import ApparelSceneContext, GetPaperDollResource, PreviewWnd

rows = []
try:
    for type_id in (53382, 53383, 53384):
        title = evetypes.GetName(type_id)
        wnd = sm.GetService('preview').PreviewType(type_id, animate=False)
        for attempt in xrange(200):
            if wnd.title.text == title and wnd.descCont.display:
                break
            blue.synchro.SleepWallclock(100)
        context = wnd.previewContainer.context
        if not isinstance(context, ApparelSceneContext) or wnd.title.text != title:
            raise RuntimeError('Aurora Preview did not load for %s' % type_id)
        mannequin = context.mannequin
        resource = GetPaperDollResource(type_id)
        style = resource.resPath.lower().split('/types/')[0]
        modifier = next(layer for layer in mannequin.doll.buildDataManager.GetModifiersAsList()
                        if layer.respath.lower() == style)
        rows.append(dict(typeID=type_id, title=title, model=mannequin.doll.gender,
                         resource=resource.resPath, variation=modifier.currentVariation,
                         diffuse=dict(modifier.mapD), luminance=dict(modifier.mapL),
                         normal=dict(modifier.mapN), specular=dict(modifier.mapSRG)))
finally:
    PreviewWnd.CloseIfOpen()

result = dict(station=session.stationid, rows=rows)
