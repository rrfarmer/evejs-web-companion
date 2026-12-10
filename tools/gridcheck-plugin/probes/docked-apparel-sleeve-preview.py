"""Measure left and right tattoo projector drops in native apparel Preview."""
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


rows = []
try:
    sm.GetService('preview').PreviewType(35832, animate=False)
    wnd = wait_for(PreviewWnd.GetIfOpen, 'No native Preview')
    wait_for(lambda: wnd.title.text == 'Astrahus' and wnd.subtitle.text, 'Astrahus not ready')
    for type_id in (33997, 34013):
        title = evetypes.GetName(type_id)
        wnd.OnDropData(None, [KeyVal(typeID=type_id)])
        wait_for(lambda: wnd.title.text == title and wnd.descCont.display, 'Sleeve tattoo did not open')
        context = wnd.previewContainer.context
        if not isinstance(context, ApparelSceneContext):
            raise RuntimeError('Expected apparel mannequin')
        mannequin = context.mannequin
        layers = [row for row in mannequin.doll.buildDataManager.GetModifiersAsList()
                  if row.respath.lower().startswith(('tattoo/armleft/', 'tattoo/armright/'))]
        if len(layers) != 1:
            raise RuntimeError('Expected one sleeve projector')
        layer = layers[0]
        decal = layer.decalData
        camera = wnd.previewContainer.sceneContainer.camera
        rows.append(dict(typeID=type_id, title=title, subtitle=wnd.subtitle.text, description=bool(wnd.desc.text),
                         model=mannequin.doll.gender, resource=GetPaperDollResource(type_id).resPath,
                         texture=decal.texturePath, mask=decal.maskPath, weight=layer.weight,
                         colorize=bool(layer.colorize), position=list(decal.GetPositionAndScale()),
                         options=list(decal.GetOptions()), ypr=list(decal.GetYPR()), height=decal.GetDimensions()[1],
                         at=list(camera.atPosition), fov=camera.fov))
finally:
    PreviewWnd.CloseIfOpen()

result = dict(pilot=session.charid, station=session.stationid, rows=rows)
