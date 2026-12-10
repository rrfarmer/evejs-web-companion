"""Measure the native mannequin materials of installed headwear."""
import blue
import evetypes
from eve.client.script.ui.shared.preview import ApparelSceneContext, GetPaperDollResource, PreviewWnd

rows = []
try:
    for type_id in (50132, 50133, 54304, 54310,
                    34056, 34059, 34060, 34061, 34057, 34058, 34062, 34063):
        title = evetypes.GetName(type_id)
        wnd = sm.GetService('preview').PreviewType(type_id, animate=False)
        for attempt in xrange(200):
            if wnd.title.text == title and wnd.descCont.display:
                break
            blue.synchro.SleepWallclock(100)
        context = wnd.previewContainer.context
        if not isinstance(context, ApparelSceneContext) or wnd.title.text != title:
            raise RuntimeError('Headwear Preview did not load for %s' % type_id)
        mannequin = context.mannequin
        layer = next(layer for layer in mannequin.doll.buildDataManager.GetModifiersAsList()
                     if layer.respath.lower().startswith('hair/headwear_'))
        camera = wnd.previewContainer.sceneContainer.camera
        rows.append(dict(typeID=type_id, title=title, model=mannequin.doll.gender,
                         resource=GetPaperDollResource(type_id).resPath, layer=layer.respath,
                         meshes=[mesh.name for mesh in layer.meshes],
                         diffuse=dict(layer.mapD), luminance=dict(layer.mapL), zones=dict(layer.mapZ),
                         normal=dict(layer.mapN), specular=dict(layer.mapSRG),
                         colors=[list(color) for color in layer.colorizeData], target=list(camera.atPosition)))
finally:
    PreviewWnd.CloseIfOpen()

result = dict(station=session.stationid, rows=rows)
