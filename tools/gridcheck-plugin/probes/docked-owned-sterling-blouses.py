"""Read native Sterling ownership, overshirt conflicts and saved full-body appearance."""
from types import FunctionType

import blue
from eve.client.script.ui.shared.portraitWindow.portraitWindow import PortraitWindow
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def wait_for_doll():
    for _ in range(75):
        window = PreviewCharacterWnd.GetIfOpen()
        context = window and window.previewContainer.context
        if context and context.character and getattr(context, 'boundingBox', None):
            return context.character.doll
        blue.pyos.synchro.SleepWallclock(180)
    raise RuntimeError('No completed native full-body preview')


def measure():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable Arnon wardrobe fixture')
    character = sm.GetService('character')
    method = character.GetAvailableTypesByCategory.__func__
    ordinary = FunctionType(method.func_code, dict(method.func_globals, ROLE_CONTENT=0),
                            method.func_name, method.func_defaults, method.func_closure)
    cc = sm.GetService('cc')
    cc.ClearMyAvailabelTypeIDs()
    owned = cc.GetMyApparel()
    registered = {row.paperdollResourceID: row for row in cfg.paperdollResources
                  if row.resGender == 0 and row.resPath.lower().startswith('topouter/')}
    eligible = sorted([dict(resource=resource, typeID=typeID) for resource, _, typeID
                       in ordinary(character, 'topouter', 'female', 8) if resource in registered],
                      key=lambda row: row['resource'])

    def snapshot(pilot, doll):
        data = character.GetCharacterAppearanceInfo(pilot)
        slots = {row.modifierLocationID: row.paperdollResourceID for row in data.modifiers
                 if row.modifierLocationID in (2, 10, 22, 25, 26)}
        layers = [dict(path=mod.respath, meshes=len(mod.meshes), colors=list(mod.colorizeData or []))
                  for mod in doll.buildDataManager.GetModifiersAsList() if mod.weight > 0
                  and mod.respath.startswith(('outer/', 'topouter/', 'topmiddle/', 'bottomouter/', 'feet/'))]
        return dict(slots=slots, layers=layers, complete=character.ValidateDollCustomizationComplete(pilot))

    victim = 140000004
    portrait = PortraitWindow.Open(charID=victim)
    try:
        portrait.SwitchToFullBody()
        saved_only = snapshot(victim, wait_for_doll())
    finally:
        PreviewCharacterWnd.CloseIfOpen()
        PortraitWindow.CloseIfOpen()

    actor = session.charid
    try:
        window = PreviewCharacterWnd.Open(charID=actor)
        doll = wait_for_doll()

        def wear(resource):
            row = cfg.paperdollResources.Get(resource)
            character.ApplyTypeToDoll(actor, row.resPath, doUpdate=False)
            window.previewContainer.context.character.Update()
            window.previewContainer.context.character.WaitForUpdate()
            return snapshot(actor, doll)

        black = wear(1017)
        jacket = wear(15026)
        gold = wear(3612)
        return dict(pilot=actor, station=session.stationid, owned=sorted(owned), registered=len(registered),
                    eligible=eligible, victim=victim, savedOnly=saved_only, black=black, jacket=jacket, gold=gold)
    finally:
        PreviewCharacterWnd.CloseIfOpen()


result = measure()
