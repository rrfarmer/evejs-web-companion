"""Measure installed material resources used by standalone apparel masks."""
import blue
import evetypes
from eve.client.script.ui.shared.preview import ApparelSceneContext, PreviewWnd

def wait_for(predicate, message):
    for attempt in xrange(200):
        value = predicate()
        if value:
            return value
        blue.synchro.SleepWallclock(100)
    raise RuntimeError(message)

rows = []
try:
    for style in ('mask_cyberpunk_m01', 'mask_cyberpunk_f01'):
        prefix = 'accessories/masks/%s/types/' % style
        type_id = min(entry.typeID for entry in cfg.paperdollResources
                      if entry.typeID and entry.resPath.lower().startswith(prefix))
        title = evetypes.GetName(type_id)
        wnd = sm.GetService('preview').PreviewType(type_id, animate=False)
        wait_for(lambda: wnd.title.text == title and wnd.descCont.display, 'Mask Preview did not load')
        context = wnd.previewContainer.context
        if not isinstance(context, ApparelSceneContext):
            raise RuntimeError('Expected apparel mannequin')
        mannequin = context.mannequin
        modifier = next(layer for layer in mannequin.doll.buildDataManager.GetModifiersAsList()
                        if layer.respath.lower().startswith('accessories/masks/'))
        effects = [
            dict(name=area.effect.name, file=area.effect.effectFilePath,
                 resources={item.name: item.resourcePath for item in area.effect.resources
                            if getattr(item, 'resourcePath', '')})
            for mesh in modifier.meshes for area in mesh.opaqueAreas if area.effect
        ]
        rows.append(dict(typeID=type_id, title=title, model=mannequin.doll.gender, path=modifier.respath,
                         effects=effects, diffuse=dict(modifier.mapD), normal=dict(modifier.mapN),
                         cutout=dict(modifier.mapMask), specular=dict(modifier.mapSRG)))
finally:
    PreviewWnd.CloseIfOpen()

result = dict(station=session.stationid, rows=rows)
