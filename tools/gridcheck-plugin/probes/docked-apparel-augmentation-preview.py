"""Measure native Preview drops for prosthetics and surface augmentations."""
import blue
import evetypes
from eve.client.script.ui.shared.preview import ApparelSceneContext, GetPaperDollResource, PreviewWnd
from utillib import KeyVal


def wait_for(predicate, message):
    for attempt in xrange(200):
        value = predicate()
        if value:
            return value
        blue.synchro.SleepWallclock(100)
    raise RuntimeError(message)


types = ((34017, 'armleft'), (34035, 'armright'), (49669, 'augmentations'), (53227, 'bodyaugmentations'))
rows = []
try:
    sm.GetService('preview').PreviewType(35832, animate=False)
    wnd = wait_for(PreviewWnd.GetIfOpen, 'No native Preview')
    wait_for(lambda: wnd.title.text == 'Astrahus' and wnd.subtitle.text, 'Astrahus not ready')
    for type_id, category in types:
        title = evetypes.GetName(type_id)
        wnd.OnDropData(None, [KeyVal(typeID=type_id)])
        wait_for(lambda: wnd.title.text == title and wnd.descCont.display, 'Augmentation preview did not open')
        context = wnd.previewContainer.context
        if not isinstance(context, ApparelSceneContext):
            raise RuntimeError('Expected apparel mannequin')
        mannequin = context.mannequin
        asset = GetPaperDollResource(type_id)
        prefix = 'makeup/%s/' % category
        layer = next(layer for layer in mannequin.doll.buildDataManager.GetModifiersAsList()
                     if layer.respath.lower().startswith(prefix))
        camera = wnd.previewContainer.sceneContainer.camera
        rows.append(dict(typeID=type_id, title=title, subtitle=wnd.subtitle.text, description=bool(wnd.desc.text),
                         model=mannequin.doll.gender, category=category, resource=asset.resPath,
                         weight=layer.weight, variation=layer.currentVariation, colors=[list(color) for color in layer.colorizeData],
                         diffuse=dict(layer.mapD), luminance=dict(layer.mapL), zones=dict(layer.mapZ), normal=dict(layer.mapN),
                         twist=dict(layer.mapTN), specular=dict(layer.mapSRG), target=list(camera.atPosition)))
finally:
    PreviewWnd.CloseIfOpen()

result = dict(pilot=session.charid, station=session.stationid, rows=rows)
