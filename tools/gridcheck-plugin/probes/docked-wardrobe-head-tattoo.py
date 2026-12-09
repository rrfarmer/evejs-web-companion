"""Read native head tattoo ownership, palettes and appearance rows."""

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
    category = cc.t_head
    catalogue = ordinary(service, category, info.genderID, info.raceID)
    choice = next(row for row in catalogue if row[2] == 59200)
    manager = GetCharacterCreationDollManager()
    manager.SetItemType(choice, doUpdate=False)
    paints, _ = controller.GetAvailableColors(category)

    def snapshot():
        material = service.GetModifierByCategory(pilot, category)
        decal = material.decalData
        rows = service.GetCharacterAppearanceInfo(pilot)
        return dict(zones=dict(material.mapZ), colors=list(material.colorizeData), layerWeight=material.weight,
                    texture=decal.texturePath, mask=decal.maskPath,
                    projection=dict(yawPitchRoll=decal.GetYPR(), positionAndScale=decal.GetPositionAndScale(),
                                    options=decal.GetOptions(), dimensions=decal.GetDimensions(), aspectRatio=decal.aspectRatio),
                    styles=[(r.modifierLocationID, r.paperdollResourceID) for r in rows.modifiers if r.modifierLocationID == 30],
                    selections=[tuple(r) for r in rows.colors if r.colorID in (26, 135)])

    initial = snapshot()
    manager.SetColorValue(category, next(p for p in paints if p[0].lower() == 'blue_a'), doUpdate=False)
    manager.SetIntensity(category, 0.65, doUpdate=False)
    manager.SetColorSpecularity(category, 0.4, doUpdate=False)
    return dict(pilot=pilot, station=session.stationid, race=info.raceID, mode=controller.GetMode(),
                catalogue=[(row[0], row[2]) for row in catalogue], palettes=paints,
                initial=initial, edited=snapshot())


result = measure()
