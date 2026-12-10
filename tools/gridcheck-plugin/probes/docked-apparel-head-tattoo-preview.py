"""Read the tattoo projector used by native docked apparel Preview."""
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


type_id = 59200
title = evetypes.GetName(type_id)
try:
    sm.GetService('preview').PreviewType(35832, animate=False)
    wnd = wait_for(PreviewWnd.GetIfOpen, 'No native Preview')
    wait_for(lambda: wnd.title.text == 'Astrahus' and wnd.subtitle.text, 'Astrahus not ready')
    wnd.OnDropData(None, [KeyVal(typeID=type_id)])
    wait_for(lambda: wnd.title.text == title and wnd.descCont.display, 'Head tattoo did not open')
    context = wnd.previewContainer.context
    if not isinstance(context, ApparelSceneContext):
        raise RuntimeError('Expected apparel mannequin')
    mannequin = context.mannequin
    layer = next(row for row in mannequin.doll.buildDataManager.GetModifiersAsList()
                 if row.respath.lower().startswith('tattoo/head/'))
    decal = layer.decalData
    camera = wnd.previewContainer.sceneContainer.camera
    data = dict(typeID=type_id, title=title, subtitle=wnd.subtitle.text, description=bool(wnd.desc.text),
                model=mannequin.doll.gender, resource=GetPaperDollResource(type_id).resPath,
                texture=decal.texturePath, mask=decal.maskPath, palette=layer.currentColorVariation,
                colors=[list(color) for color in layer.colorizeData], weight=layer.weight,
                position=list(decal.GetPositionAndScale()), height=decal.GetDimensions()[1],
                at=list(camera.atPosition), fov=camera.fov)
finally:
    PreviewWnd.CloseIfOpen()

result = dict(pilot=session.charid, station=session.stationid, data=data)
