"""Measure the native breathing layer against the same preview with its weight set to zero."""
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
        names = ('LeftLung', 'RightLung', 'Spine2', 'LeftShoulder', 'Head', 'Hips')
        joints = [(name, avatar.GetBoneIndex(name)) for name in names]
        joints = [(name, index) for name, index in joints if index is not None and 0 <= index < 4294967295]
        breathing = next(p for p in updater.parameters if p.nodename == 'Controls' and p.name == 'BreathingAmount')
        default = breathing.value
        started = blue.os.GetWallclockTimeNow()
        samples = []
        for i in range(12):
            pair = []
            for weight in (default, 0.0):
                animparams.SetGstateParameter('BreathingAmount', weight, params)
                blue.pyos.synchro.SleepWallclock(100)
                pair.append(dict((name, list(avatar.GetBonePosition(index))) for name, index in joints))
            elapsed = (blue.os.GetWallclockTimeNow() - started) / 10000000.0
            samples.append(dict(elapsed=elapsed, full=pair[0], zero=pair[1]))
            blue.pyos.synchro.SleepWallclock(250)
        animparams.SetGstateParameter('BreathingAmount', default, params)
        return dict(pilot=session.charid, station=session.stationid, character=character,
                    networkType=type(updater).__name__, animator=updater.gStateResPath,
                    enabled=bool(updater.animationEnabled),
                    mode=params.GetControlParameter('ControlParameters|NetworkMode'),
                    default=default, samples=samples)
    finally:
        PreviewCharacterWnd.CloseIfOpen()
        PortraitWindow.CloseIfOpen()


result = measure()
