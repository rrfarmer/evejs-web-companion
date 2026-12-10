"""Measure docked garment drops onto the native mannequin."""
import blue
import evetypes
from eve.client.script.ui.shared.preview import ApparelSceneContext, PreviewWnd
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
    wnd = wait_for(PreviewWnd.GetIfOpen, 'No Preview window')
    wait_for(lambda: wnd.title.text == 'Astrahus' and wnd.subtitle.text, 'Astrahus not ready')
    for type_id in (4061, 34169):
        name = evetypes.GetName(type_id)
        wnd.OnDropData(None, [KeyVal(typeID=type_id)])
        wait_for(lambda: wnd.title.text == name and wnd.descCont.display, 'Apparel title and description not ready')
        context = wnd.previewContainer.context
        if not isinstance(context, ApparelSceneContext):
            raise RuntimeError('Expected the mannequin scene')
        camera = wnd.previewContainer.sceneContainer.camera
        doll = context.mannequin.doll
        mapping = next(resource for resource in cfg.paperdollResources if resource.typeID == type_id)
        rows.append(dict(typeID=type_id, title=wnd.title.text, subtitle=wnd.subtitle.text, desc=bool(wnd.desc.text),
                         gender=doll.gender, path=mapping.resPath,
                         fov=camera.fov, at=list(camera.atPosition), near=camera.maxZoom, far=camera.minZoom,
                         meshes=sorted(mesh.name for mesh in doll.buildDataManager.GetMeshes(includeClothMeshes=True))))
finally:
    PreviewWnd.CloseIfOpen()

result = dict(rows=rows, station=session.stationid, pilot=session.charid)
