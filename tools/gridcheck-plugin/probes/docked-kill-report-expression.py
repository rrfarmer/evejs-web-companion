"""Measure native facial expressions with the facial layer at default and zero weight."""
import math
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
        names = ('fj_lip_upper_center', 'fj_lip_lower_center', 'fj_lip_cornerLeft',
                 'fj_lip_cornerRight', 'fj_jaw', 'fj_leftEye_upperLid_inner', 'Head')
        joints = [(name, avatar.GetBoneIndex(name)) for name in names]
        joints = [(name, index) for name, index in joints if index is not None and 0 <= index < 4294967295]
        controls = dict((p.name, p.value) for p in updater.parameters if p.nodename == 'Controls')
        default = controls['EmotionsAmount']
        started = blue.os.GetWallclockTimeNow()
        samples = []
        for i in range(100):
            pair = []
            for weight in (default, 0.0):
                animparams.SetGstateParameter('EmotionsAmount', weight, params)
                blue.pyos.synchro.SleepWallclock(90)
                pair.append(dict((name, list(avatar.GetBonePosition(index))) for name, index in joints))
            elapsed = (blue.os.GetWallclockTimeNow() - started) / 10000000.0
            gaps = dict((name, math.sqrt(sum((a - b) ** 2 for a, b in zip(pair[0][name], pair[1][name]))))
                        for name, _ in joints)
            samples.append(dict(elapsed=elapsed, gaps=gaps, full=pair[0], zero=pair[1]))
            animparams.SetGstateParameter('EmotionsAmount', default, params)
            blue.pyos.synchro.SleepWallclock(250)
        peaks = sorted(samples, key=lambda s: max(s['gaps'][name] for name in names[:4]), reverse=True)[:5]
        return dict(pilot=session.charid, station=session.stationid, character=character,
                    networkType=type(updater).__name__, animator=updater.gStateResPath,
                    enabled=bool(updater.animationEnabled),
                    mode=params.GetControlParameter('ControlParameters|NetworkMode'),
                    default=default, controls=controls, samples=len(samples), elapsed=samples[-1]['elapsed'],
                    peaks=peaks)
    finally:
        PreviewCharacterWnd.CloseIfOpen()
        PortraitWindow.CloseIfOpen()


result = measure()
