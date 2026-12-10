"""Read the installed Preview interior lights on the apparel mannequin."""
import blue
from eve.client.script.ui.shared.preview import ApparelSceneContext, PreviewWnd

try:
    wnd = sm.GetService('preview').PreviewType(4061, animate=False)
    for attempt in xrange(200):
        if wnd.title.text and wnd.descCont.display:
            break
        blue.synchro.SleepWallclock(100)
    context = wnd.previewContainer.context
    if not isinstance(context, ApparelSceneContext) or not wnd.title.text:
        raise RuntimeError('Expected a loaded apparel mannequin')
    scene = wnd.previewContainer.sceneContainer.scene
    lights = []
    for light in scene.lights:
        lights.append(dict(name=light.name, position=list(light.position), color=list(light.color),
                           radius=light.radius, falloff=light.falloff,
                           inner=light.coneAlphaInner, outer=light.coneAlphaOuter,
                           direction=list(light.coneDirection),
                           castsShadows=getattr(light, 'castShadows', None)))
    data = dict(station=session.stationid, title=wnd.title.text, lights=lights)
finally:
    PreviewWnd.CloseIfOpen()

result = data
