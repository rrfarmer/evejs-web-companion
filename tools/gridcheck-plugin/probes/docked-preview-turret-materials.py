"""Compare authored and faction-adjusted turret Preview shader parameters."""
import blue
import evetypes
import trinity
from eve.client.script.ui.shared.preview import PreviewWnd, TurretSceneContext
from fsdBuiltData.common.graphicIDs import GetGraphicFile, GetSofFactionName


def shader_values(turret):
    return {name: list(value) for name, value in turret.turretEffect.constParameters
            if name.startswith('Mtl') or name == 'GeneralGlowColor'}


rows = []
try:
    for type_id in (450, 483, 484, 499, 10678, 45009):
        graphic = evetypes.GetGraphicID(type_id)
        raw = shader_values(trinity.Load(GetGraphicFile(graphic)))
        title = evetypes.GetName(type_id)
        wnd = sm.GetService('preview').PreviewType(type_id, animate=False)
        for attempt in xrange(200):
            if wnd.title.text == title and wnd.subtitle.text:
                break
            blue.synchro.SleepWallclock(50)
        else:
            raise RuntimeError('Turret Preview did not settle')
        container = wnd.previewContainer
        if not isinstance(container.context, TurretSceneContext):
            raise RuntimeError('Expected turret Preview')
        model = next(obj for obj in container.sceneContainer.scene.objects if obj.turretSets)
        values = shader_values(model.turretSets[0])
        rows.append(dict(typeID=type_id, graphic=graphic, faction=GetSofFactionName(graphic),
                         raw=raw, values=values, changed=sorted(name for name in values if raw.get(name) != values[name])))
finally:
    PreviewWnd.CloseIfOpen()
result = dict(station=session.stationid, rows=rows)
