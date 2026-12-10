"""Measure female and male apparel mannequins in native docked Preview."""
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


male = next(row.typeID for row in cfg.paperdollResources
            if row.typeID and row.resGender == 1 and row.resPath.lower().endswith('/jacketmfbr01_caldari.type'))
joints = ('Head', 'Neck', 'Spine', 'Hips', 'LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm',
          'LeftHand', 'RightHand', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot')
rows = []
try:
    sm.GetService('preview').PreviewType(35832, animate=False)
    wnd = wait_for(PreviewWnd.GetIfOpen, 'No native Preview')
    wait_for(lambda: wnd.title.text == 'Astrahus' and wnd.subtitle.text, 'Astrahus not ready')
    for type_id in (4061, male):
        title = evetypes.GetName(type_id)
        wnd.OnDropData(None, [KeyVal(typeID=type_id)])
        wait_for(lambda: wnd.title.text == title and wnd.descCont.display, 'Apparel window not ready')
        context = wnd.previewContainer.context
        if not isinstance(context, ApparelSceneContext):
            raise RuntimeError('Expected apparel scene')
        avatar = context.mannequin.avatar
        for _ in xrange(35):
            indices = [(joint, avatar.GetBoneIndex(joint)) for joint in joints]
            indices = [(joint, index) for joint, index in indices if index is not None and 0 <= index < 4294967295]
            if indices:
                break
            blue.synchro.SleepWallclock(150)
        samples = []
        for _ in xrange(4):
            samples.append(dict((name, list(avatar.GetBonePosition(index))) for name, index in indices))
            blue.synchro.SleepWallclock(180)
        animation = avatar.animationUpdater
        rows.append(dict(typeID=type_id, title=title, model=context.mannequin.doll.gender, animation=animation.resPath,
                         updater=type(animation).__name__, samples=samples))
finally:
    PreviewWnd.CloseIfOpen()

result = dict(pilot=session.charid, station=session.stationid, rows=rows)
