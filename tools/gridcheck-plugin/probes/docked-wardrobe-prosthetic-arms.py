"""Measure the native arm options, palette maps and body augmentation occlusion."""

from types import FunctionType

import blue
import charactercreator.const as cc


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
    catalogue = {}
    for side, key, type_id in [('left', cc.pr_armleft, 34017), ('right', cc.pr_armright, 34035)]:
        choices = ordinary(service, key, info.genderID, info.raceID)
        catalogue[side] = [(row[0], row[2]) for row in choices]
        resource = cfg.paperdollResources.Get(next(row[0] for row in choices if row[2] == type_id))
        service.ApplyTypeToDoll(pilot, resource.resPath, doUpdate=False)

    manager = service.GetSingleCharacter(pilot).GetDoll().buildDataManager

    def measure_arm(key):
        layer = service.GetModifierByCategory(pilot, key)
        return dict(path=layer.respath, luminance=dict(layer.mapL), zones=dict(layer.mapZ),
                    normal=dict(layer.mapN), specular=dict(layer.mapSRG), colors=list(layer.colorizeData),
                    weight=layer.weight, occlusion=manager.GetOcclusionWeight(layer))

    def snapshot():
        rows = service.GetCharacterAppearanceInfo(pilot).modifiers
        return dict(left=measure_arm(cc.pr_armleft), right=measure_arm(cc.pr_armright),
                    rows=[(row.modifierLocationID, row.paperdollResourceID) for row in rows
                          if row.modifierLocationID in (157, 158, 201, 202)])

    visible = snapshot()
    service.ApplyTypeToDoll(pilot, cfg.paperdollResources.Get(2194).resPath, doUpdate=False)
    return dict(pilot=pilot, station=session.stationid, catalogue=catalogue, visible=visible, covered=snapshot())


result = measure()
