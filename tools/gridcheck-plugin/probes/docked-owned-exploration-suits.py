"""Measure authored exploration-suit slot changes in the native wardrobe fixture."""
from types import FunctionType

import blue
import evetypes
from eve.client.script.ui.shared.preview import PreviewCharacterWnd


def measure():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable Arnon wardrobe fixture')
    pilot = session.charid
    character = sm.GetService('character')
    method = character.GetAvailableTypesByCategory.__func__
    ordinary = FunctionType(method.func_code, dict(method.func_globals, ROLE_CONTENT=0),
                            method.func_name, method.func_defaults, method.func_closure)
    cc = sm.GetService('cc')
    cc.ClearMyAvailabelTypeIDs()
    owned = cc.GetMyApparel()
    families = ('outer/explorationsuit_f01/', 'outer/explorationsuit_m01/')
    registered = {row.paperdollResourceID: row for row in cfg.paperdollResources
                  if row.resPath.lower().startswith(families)}
    eligible = sorted(resource for resource, _, _ in ordinary(character, 'outer', 'female', 8)
                      if resource in registered)
    if eligible != [16234, 16444]:
        raise RuntimeError('Expected the owned Japan and AIR suits: %r' % eligible)

    window = PreviewCharacterWnd.Open(charID=pilot)
    try:
        for _ in range(75):
            context = window.previewContainer.context
            if context and context.character and getattr(context, 'boundingBox', None):
                break
            blue.pyos.synchro.SleepWallclock(180)
        else:
            raise RuntimeError('No completed wardrobe preview')

        def snapshot():
            active = character.GetCharacterAppearanceInfo(pilot).modifiers
            slots = {row.modifierLocationID: row.paperdollResourceID for row in active
                     if row.modifierLocationID in (10, 22, 25)}
            try:
                clothed = character.ValidateDollCustomizationComplete(pilot)
            except UserError as exc:
                if exc.msg != 'MissingRequiredClothing':
                    raise
                clothed = False
            manager = context.character.doll.buildDataManager
            visible = [mod.respath for mod in manager.GetModifiersAsList() if mod.weight > 0
                       and mod.respath.startswith(('outer/', 'feet/', 'bottomouter/'))]
            return dict(slots=slots, clothed=clothed, visible=visible)

        def wear(*resources):
            for resource in resources:
                row = cfg.paperdollResources.Get(resource)
                character.ApplyTypeToDoll(pilot, row.resPath, doUpdate=False)
            context.character.Update()
            context.character.WaitForUpdate()
            return snapshot()

        base = snapshot()
        air = wear(16444)
        feet = wear(base['slots'][22])
        japan = wear(base['slots'][25], 16234)
        return dict(pilot=pilot, station=session.stationid, registered=len(registered), owned=sorted(owned),
                    names=[evetypes.GetName(registered[id].typeID) for id in eligible],
                    base=base, air=air, feet=feet, japan=japan)
    finally:
        PreviewCharacterWnd.CloseIfOpen()


result = measure()
