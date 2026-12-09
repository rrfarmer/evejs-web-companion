"""Measure the native full-body Combat Log camera from its active scene."""
import blue
import geo2
from eve.client.script.ui.shared.portraitWindow.portraitWindow import PortraitWindow
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def measure():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable native Arnon portrait fixture')
    character = 140000004
    recent = sm.RemoteSvc('charMgr').GetRecentShipKillsAndLosses(25, None)
    if character not in [row.victimCharacterID for row in recent]:
        raise RuntimeError('The portrait must be present in the native Combat Log')
    portrait = PortraitWindow.Open(charID=character)
    try:
        portrait.SwitchToFullBody()
        for _ in range(60):
            window = PreviewCharacterWnd.GetIfOpen()
            preview = window and window.previewContainer
            context = preview and preview.context
            if context and context.character and getattr(context, 'boundingBox', None):
                break
            blue.pyos.synchro.SleepWallclock(200)
        else:
            raise RuntimeError('No completed native character preview')
        blue.pyos.synchro.SleepWallclock(400)
        scene = preview.sceneContainer
        camera = scene.camera

        def snapshot():
            eye, target = camera.GetEyePosition(), camera.GetAtPosition()
            return dict(eye=list(eye), target=list(target), distance=geo2.Vec3Distance(eye, target),
                        yaw=camera.GetYaw(), pitch=camera.GetPitch(), zoom=camera.GetZoomLinear())

        initial = snapshot()
        camera.SetZoomLinear(0)
        near = snapshot()
        camera.SetZoomLinear(1)
        far = snapshot()
        camera.SetZoomLinear(initial['zoom'])
        return dict(pilot=session.charid, station=session.stationid, character=character,
                    bounds=[list(point) for point in context.boundingBox], sceneFov=scene.fov, cameraFov=camera.fov,
                    frontClip=scene.frontClip, backClip=scene.backClip, cameraFarClip=camera.farClip,
                    viewport=[scene.viewport.width, scene.viewport.height], panLimits=list(scene.verticalPanLimits),
                    pitchLimits=[camera.kMinPitch, camera.kMaxPitch], orbitSpeed=camera.kOrbitSpeed,
                    initial=initial, near=near, far=far)
    finally:
        PreviewCharacterWnd.CloseIfOpen()
        PortraitWindow.CloseIfOpen()


result = measure()
