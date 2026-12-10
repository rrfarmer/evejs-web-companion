"""Measure default clothing resources under native Preview garments."""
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
    wnd = wait_for(PreviewWnd.GetIfOpen, 'No native Preview')
    wait_for(lambda: wnd.title.text == 'Astrahus' and wnd.subtitle.text, 'Astrahus not ready')
    for type_id in (4061, 34156):
        title = evetypes.GetName(type_id)
        wnd.OnDropData(None, [KeyVal(typeID=type_id)])
        wait_for(lambda: wnd.title.text == title and wnd.descCont.display, 'Apparel window not ready')
        context = wnd.previewContainer.context
        if not isinstance(context, ApparelSceneContext):
            raise RuntimeError('Expected apparel scene')
        character = context.mannequin
        rendered = list(character.visualModel.meshes)
        layers = [dict(path=modifier.respath, weight=modifier.weight, variation=modifier.currentVariation,
                       color=modifier.currentColorVariation, colors=[list(color) for color in modifier.colorizeData],
                       luminance=dict(modifier.mapL), normal=dict(modifier.mapN), specular=dict(modifier.mapSRG),
                       zones=dict(getattr(modifier, 'mapZ', {})),
                       geometries=sorted(set(modifier.meshGeometryResPaths.values())),
                       drawn=sum(mesh in rendered for mesh in modifier.meshes))
                  for modifier in character.doll.buildDataManager.GetModifiersAsList(showHidden=True)
                  if modifier.respath.startswith(('bottomouter/', 'feet/', 'topinner/', 'hands/',
                                                  'dependants/boottucking/', 'dependants/bootmasks/'))]
        rows.append(dict(typeID=type_id, title=title, model=character.doll.gender, layers=layers))
finally:
    PreviewWnd.CloseIfOpen()

result = dict(pilot=session.charid, station=session.stationid, rows=rows)
