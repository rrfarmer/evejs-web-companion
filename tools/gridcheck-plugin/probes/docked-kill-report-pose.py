"""Measure the native full-body Combat Log rig and its active animation network."""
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
        names = ('Head', 'Neck', 'Spine', 'Spine1', 'Spine2', 'Pelvis', 'Hips',
                 'LeftShoulder', 'RightShoulder', 'LeftArm', 'RightArm',
                 'LeftForeArm', 'RightForeArm', 'LeftHand', 'RightHand',
                 'LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot')
        joints = [(name, avatar.GetBoneIndex(name)) for name in names]
        joints = [(name, index) for name, index in joints if index is not None and 0 <= index < 4294967295]
        samples = []
        for _ in range(6):
            samples.append(dict((name, list(avatar.GetBonePosition(index))) for name, index in joints))
            blue.pyos.synchro.SleepWallclock(350)

        return dict(pilot=session.charid, station=session.stationid, character=character,
                    geometry=avatar.visualModel.geometryResPath, networkType=type(updater).__name__,
                    animator=getattr(updater, 'gStateResPath', None),
                    enabled=bool(getattr(updater, 'animationEnabled', False)),
                    mode=params.GetControlParameter('ControlParameters|NetworkMode'),
                    methods=[name for name in dir(updater) if any(token in name.lower() for token in ('state', 'animation', 'bone'))],
                    boneMethods=[name for name in dir(avatar) if 'bone' in name.lower()],
                    joints=[name for name, _ in joints], samples=samples)
    finally:
        PreviewCharacterWnd.CloseIfOpen()
        PortraitWindow.CloseIfOpen()


result = measure()
