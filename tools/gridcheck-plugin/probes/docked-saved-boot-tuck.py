"""Measure the saved boot-tuck load and the explicit edit on the native full-body preview."""
import blue
from eve.client.script.ui.shared.portraitWindow.portraitWindow import PortraitWindow
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def measure():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable native Arnon preview fixture')
    target = 140000004
    dna = sm.RemoteSvc('paperDollServer').GetPaperDollData(target)
    boots = next(row for row in dna.modifiers if row.modifierLocationID == 22)
    stored = (boots.modifierLocationID, boots.paperdollResourceID, boots.paperdollResourceVariation)
    if stored != (22, 14733, 1):
        raise RuntimeError('Expected the saved outside-boots variant')
    portrait = PortraitWindow.Open(charID=target)
    try:
        portrait.SwitchToFullBody()
        for _ in range(75):
            window = PreviewCharacterWnd.GetIfOpen()
            context = window and window.previewContainer.context
            if context and context.character and getattr(context, 'boundingBox', None):
                break
            blue.pyos.synchro.SleepWallclock(180)
        else:
            raise RuntimeError('No completed native portrait preview')
        def snapshot():
            manager = context.character.doll.buildDataManager
            layers = [dict(path=mod.respath, weight=mod.weight, variation=mod.currentVariation)
                      for mod in manager.GetModifiersAsList(showHidden=True)
                      if mod.respath.startswith(('dependants/boottucking/', 'dependants/bootmasks/'))]
            weights = {key: value for key, value in manager.GetMorphTargets().items()
                       if key.startswith(('pantstuck', 'pinchboot'))}
            return dict(layers=layers, weights=weights)
        saved = snapshot()
        sm.GetService('character').ApplyItemToDoll(target, 'dependants/boottucking', 'standard',
                                                  removeFirst=True, variation='v1', doUpdate=False)
        context.character.Update()
        context.character.WaitForUpdate()
        return dict(pilot=session.charid, character=target, station=session.stationid,
                    boots=stored, saved=saved, edited=snapshot())
    finally:
        PreviewCharacterWnd.CloseIfOpen()
        PortraitWindow.CloseIfOpen()


result = measure()
