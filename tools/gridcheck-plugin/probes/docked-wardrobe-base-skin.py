"""Measure which native recustomization modes show base skin controls."""

import blue
import charactercreator.const as cc
from paperdoll.common.state import State


def measure():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable Arnon recustomization fixture')

    uicore.cmd.OpenCharacterCustomization()
    for _ in range(100):
        controller = getattr(uicore.layer.charactercreation, 'controller', None)
        step = getattr(controller, 'step', None)
        menu = getattr(step, 'assetMenu', None)
        if menu and not menu.destroyed:
            break
        blue.pyos.synchro.SleepWallclock(250)
    else:
        raise RuntimeError('No active native customization asset menu')

    def snapshot():
        pickers = [picker for picker in step.assetMenu.mainContainter.children
                   if getattr(picker, 'modifier', None) is not None]
        skin = next((picker for picker in pickers if picker.modifier == cc.SKINGROUP), None)
        controls = [getattr(control, 'modifier', None) for control in skin.assetParent.children] if skin else []
        return dict(mode=controller.GetMode(), editable=controller.CanChangeBaseAppearance(),
                    skin=skin is not None, controls=controls,
                    hair=any(picker.modifier == cc.hair for picker in pickers))

    limited = snapshot()
    if limited['mode'] != cc.MODE_LIMITED_RECUSTOMIZATION:
        raise RuntimeError('Expected the real docked launch to use limited mode')
    try:
        controller.SetMode(controller.GetModeIDForDollState(State.resculpting))
        step.ReloadAssetMenu()
        resculpt = snapshot()
        controller.SetMode(controller.GetModeIDForDollState(State.no_existing_customization))
        first_appearance = snapshot()
        return dict(pilot=session.charid, station=session.stationid, limited=limited, resculpt=resculpt,
                    firstAppearance=first_appearance)
    finally:
        controller.SetMode(cc.MODE_LIMITED_RECUSTOMIZATION)


result = measure()
