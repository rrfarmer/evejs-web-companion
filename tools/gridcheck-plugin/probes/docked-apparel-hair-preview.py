"""Measure the native mannequin materials of item-linked hair."""
import blue
import evetypes
from eve.client.script.ui.shared.preview import ApparelSceneContext, GetPaperDollResource, PreviewWnd

rows = []
try:
    for type_id in (34078, 34077, 34067, 34075, 4096):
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
                     if layer.respath.lower().startswith('hair/'))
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
