"""Measure native eyelid positions as the full-body squint layer is enabled and disabled."""
import blue
from charactercreator.client import animparams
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
        avatar = context.character.avatar
        updater = avatar.animationUpdater
        params = animparams.GetParamsPerAvatar(avatar, character)
        names = ('fj_leftEye_upperLid_inner', 'fj_rightEye_upperLid_inner',
                 'fj_eyeballLeft', 'fj_eyeballRight', 'Head')
        joints = [(name, avatar.GetBoneIndex(name)) for name in names]
        joints = [(name, index) for name, index in joints if index is not None and 0 <= index < 4294967295]
        controls = dict((p.name, p.value) for p in updater.parameters if p.nodename == 'Controls')
        default = controls['SquintAmount']
        samples = []
        for i in range(20):
            pair = {}
            order = (default, 0.0) if i % 2 == 0 else (0.0, default)
            for weight in order:
                animparams.SetGstateParameter('SquintAmount', weight, params)
                blue.pyos.synchro.SleepWallclock(75)
                pair[weight] = dict((name, list(avatar.GetBonePosition(index))) for name, index in joints)
            samples.append(dict(full=pair[default], zero=pair[0.0]))
        animparams.SetGstateParameter('SquintAmount', default, params)
        return dict(pilot=session.charid, station=session.stationid, character=character,
                    networkType=type(updater).__name__, animator=updater.gStateResPath,
                    enabled=bool(updater.animationEnabled),
                    mode=params.GetControlParameter('ControlParameters|NetworkMode'),
                    default=default, controls=controls, pairs=samples)
    finally:
        PreviewCharacterWnd.CloseIfOpen()
        PortraitWindow.CloseIfOpen()


result = measure()
