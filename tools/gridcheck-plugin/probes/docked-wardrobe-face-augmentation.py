"""Read an owned augmentation catalogue and its native paper-doll modifier."""

from types import FunctionType

import blue
import charactercreator.const as cc
import evetypes


def measure():
    pilot = session.charid
    if pilot != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable Arnon wardrobe fixture')
    uicore.cmd.OpenCharacterCustomization()
    for _ in range(120):
        controller = getattr(uicore.layer.charactercreation, 'controller', None)
        step = getattr(controller, 'step', None)
        if getattr(step, 'assetMenu', None):
            break
        blue.pyos.synchro.SleepWallclock(250)
    else:
        raise RuntimeError('No active native customization asset menu')

    service = sm.GetService('character')
    info = controller.GetInfo()
    method = service.GetAvailableTypesByCategory.__func__
    ordinary = FunctionType(method.func_code, dict(method.func_globals, ROLE_CONTENT=0),
                            method.func_name, method.func_defaults, method.func_closure)
    category, chosen = cc.augm_body, None
    choices = ordinary(service, category, info.genderID, info.raceID)
    chosen = next((row for row in choices if row[2] == 53227), None)
    if chosen is None:
        category = cc.augm_face
        choices = ordinary(service, category, info.genderID, info.raceID)
        chosen = next(row for row in choices if row[2] == 49669)
    before = service.GetCharacterAppearanceInfo(pilot)
    resource = cfg.paperdollResources.Get(chosen[0])
    service.ApplyTypeToDoll(pilot, resource.resPath, doUpdate=False)
    after = service.GetCharacterAppearanceInfo(pilot)
    layer = service.GetModifierByCategory(pilot, category)

    def rows(data):
        return [(row.modifierLocationID, row.paperdollResourceID) for row in data.modifiers
                if row.modifierLocationID in (201, 202)]

    return dict(pilot=pilot, station=session.stationid, mode=controller.GetMode(), category=category,
                catalogue=[dict(id=resource_id, typeID=type_id, name=evetypes.GetName(type_id))
                           for resource_id, _, type_id in choices],
                before=rows(before), after=rows(after), maps=dict(diffuse=dict(layer.mapD), luminance=dict(layer.mapL),
                normal=dict(layer.mapN), twist=dict(layer.mapTN), specular=dict(layer.mapSRG)))


result = measure()
