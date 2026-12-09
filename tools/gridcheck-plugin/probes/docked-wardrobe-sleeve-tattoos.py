"""Read both native sleeve catalogues and apply and clear each side on the disposable doll."""

from types import FunctionType

import blue
import charactercreator.const as cc
import evetypes
from eve.client.script.ui.login.charcreation_new.dollManager import GetCharacterCreationDollManager


def measure():
    pilot = session.charid
    if pilot != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable Arnon wardrobe fixture')
    uicore.cmd.OpenCharacterCustomization()
    for _ in range(120):
        controller = getattr(uicore.layer.charactercreation, 'controller', None)
        if getattr(getattr(controller, 'step', None), 'assetMenu', None):
            break
        blue.pyos.synchro.SleepWallclock(250)
    else:
        raise RuntimeError('No active native customization asset menu')

    service = sm.GetService('character')
    info = controller.GetInfo()
    method = service.GetAvailableTypesByCategory.__func__
    ordinary = FunctionType(method.func_code, dict(method.func_globals, ROLE_CONTENT=0),
                            method.func_name, method.func_defaults, method.func_closure)
    manager = GetCharacterCreationDollManager()
    slots = (('left', cc.t_armleft, 33997), ('right', cc.t_armright, 34013))
    catalogue = {}
    for key, category, replacement in slots:
        choices = ordinary(service, category, info.genderID, info.raceID)
        catalogue[key] = dict(rows=[(row[0], row[2], evetypes.GetName(row[2])) for row in choices],
                              colorControl=category in cc.COLORMAPPING)

    def saved():
        appearance = service.GetCharacterAppearanceInfo(pilot)
        return sorted((r.modifierLocationID, r.paperdollResourceID) for r in appearance.modifiers
                      if r.modifierLocationID in (123, 124))

    initial = saved()
    for key, category, replacement in slots:
        choices = ordinary(service, category, info.genderID, info.raceID)
        manager.SetItemType(next(row for row in choices if row[2] == replacement), doUpdate=False)
    updated = saved()
    manager.ClearCategory(cc.t_armleft, doUpdate=False)
    leftCleared = saved()
    manager.ClearCategory(cc.t_armright, doUpdate=False)
    return dict(pilot=pilot, station=session.stationid, mode=controller.GetMode(), catalogue=catalogue,
                initial=initial, updated=updated, leftCleared=leftCleared, cleared=saved())


result = measure()
