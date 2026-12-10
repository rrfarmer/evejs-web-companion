"""Measure right-button and two-button panning in the native Full Body preview."""
import blue
import geo2
from eve.client.script.ui.shared import preview as native_preview
from utillib import KeyVal


def observe():
    if not session.stationid or native_preview.PreviewCharacterWnd.GetIfOpen():
        raise RuntimeError('Expected a docked pilot with no Full Body preview')
    character = 140000001
    ui = native_preview.uicore
    controls = KeyVal(rightbtn=True, leftbtn=False, dy=0)
    class ProjectedUI(object):
        def __getattr__(self, attribute):
            return controls if attribute == 'uilib' else getattr(ui, attribute)

    try:
        window = sm.GetService('preview').PreviewCharacter(character)
        container = window.previewContainer
        for _ in xrange(100):
            context = container.context
            if (context and context.character and getattr(context, 'boundingBox', None)
                    and container.sceneContainer.verticalPanEnabled):
                break
            blue.pyos.synchro.SleepWallclock(150)
        else:
            raise RuntimeError('Expected a loaded Full Body preview')
        scene = container.sceneContainer
        camera = scene.camera
        navigation = container.navigation

        def snapshot(step):
            eye, target = camera.GetEyePosition(), camera.GetAtPosition()
            return dict(step=step, eye=list(eye), target=list(target), zoomDistance=camera.GetZoomDistance(),
                        distance=geo2.Vec3Distance(eye, target), cursor=navigation.cursor)

        states = [snapshot('initial')]
        for step, left, dy in (('right', False, 57), ('both', True, 57),
                               ('right-again', False, 57), ('upper-limit', False, 3000),
                               ('lower-limit', True, -3000)):
            controls.leftbtn = left
            controls.dy = dy
            native_preview.uicore = ProjectedUI()
            try:
                navigation.UpdateCursor()
                navigation.OnMouseMove()
            finally:
                native_preview.uicore = ui
            states.append(snapshot(step))
        return dict(station=session.stationid, character=character, limits=list(scene.verticalPanLimits), states=states)
    finally:
        native_preview.uicore = ui
        native_preview.PreviewCharacterWnd.CloseIfOpen()


result = observe()
