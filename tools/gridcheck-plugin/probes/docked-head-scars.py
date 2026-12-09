"""Measure the native head-scar catalogue and authored maps on a disposable doll."""

from types import FunctionType

import blue
import charactercreator.const as cc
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
    choices = ordinary(service, cc.s_head, info.genderID, info.raceID)

    def rows():
        appearance = service.GetCharacterAppearanceInfo(pilot)
        return sorted((r.modifierLocationID, r.paperdollResourceID) for r in appearance.modifiers
                      if r.modifierLocationID in (24, 28))

    def maps():
        layer = service.GetModifierByCategory(pilot, cc.s_head)
        return dict(rows=rows(), path=layer.GetResPath(), weight=layer.weight, colorize=bool(layer.colorize),
                    diffuse=layer.mapD.get('head'), masked=layer.mapMN.get('head'), twist=layer.mapTN.get('head'),
                    specular=layer.mapSRG.get('head'))

    initial = maps()
    sampled = []
    for resource in (96, 299):
        manager.SetItemType(next(row for row in choices if row[0] == resource), doUpdate=False)
        sampled.append(maps())
    manager.ClearCategory(cc.s_head, doUpdate=False)
    return dict(pilot=pilot, station=session.stationid, mode=controller.GetMode(), category=cc.s_head,
                colorControl=cc.s_head in cc.COLORMAPPING, initial=initial, sampled=sampled, removed=rows(),
                catalogue=[(row[0], row[1][0], row[1][1], row[2]) for row in choices])


result = measure()
