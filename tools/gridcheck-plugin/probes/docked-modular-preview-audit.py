"""Measure native modular ship Preview geometry and material bindings."""
import blue
import evetypes
from eve.client.script.ui.shared.info.shipInfoWindow import ShipInfoWindow
from eve.client.script.ui.shared.preview import PreviewWnd, gfxutils
from eve.client.script.ui.station.assembleModularShip import AssembleShip
from eve.common.lib import appConst as const
from utillib import KeyVal


def wait_for(read, description):
    for attempt in xrange(150):
        value = read()
        if value:
            return value
        blue.synchro.SleepWallclock(100)
    raise RuntimeError('Timed out waiting for %s' % description)


def current_scene(wnd, type_id, selected):
    container = wnd.previewContainer
    context = container.context
    if (getattr(context, 'typeID', None) == type_id and
            (getattr(context, 'subsystems', None) or {}) == selected):
        scene = container.sceneContainer.scene
        if scene is not None and wnd.title.text == evetypes.GetName(type_id):
            for model in scene.objects:
                if getattr(model, 'boundingSphereRadius', 0):
                    return model


def describe_model(model, type_id, selected):
    mesh = model.mesh
    areas = []
    for area in mesh.opaqueAreas:
        areas.append(dict(name=area.name, index=area.index, count=area.count,
                          effect=area.effect.effectFilePath if area.effect else None))
    return dict(dna=gfxutils.BuildSOFDNAFromTypeID(type_id, multiHullTypeIDList=selected.values()),
                geometry=mesh.geometryResPath, opaqueAreas=areas, radius=model.boundingSphereRadius)


def observe():
    preview = sm.GetService('preview')
    godma = sm.GetService('godma')
    rows = []

    def ship_info(type_id):
        for window in uicore.registry.GetWindows():
            if isinstance(window, ShipInfoWindow) and window.typeID == type_id:
                scene = window._live_preview
                if scene is not None and scene.model is not None:
                    return window
    try:
        for type_id in (29984, 29986, 29988, 29990):
            PreviewWnd.CloseIfOpen()
            preview.PreviewType(type_id, animate=False)
            info = wait_for(lambda: ship_info(type_id), 'Ship Info preview')
            info_model = info._live_preview.model
            routed = dict(tab=info._selectedTab, dna=gfxutils.BuildSOFDNAFromTypeID(type_id),
                          radius=info_model.boundingSphereRadius,
                          picker=AssembleShip.GetIfOpen('PreviewSubSystems') is not None)
            info.Close()
            wnd = preview.PreviewType(35832, animate=False)
            wait_for(lambda: current_scene(wnd, 35832, {}), 'Astrahus Preview')
            wnd.OnDropData(None, [KeyVal(typeID=type_id)])
            chooser = wait_for(lambda: AssembleShip.GetIfOpen('PreviewSubSystems'), evetypes.GetName(type_id) + ' subsystem picker')
            wait_for(lambda: chooser.ship.typeID == type_id, evetypes.GetName(type_id))
            selected = chooser.getSubSystems()
            catalogue = []
            for group_id, choices in sorted(chooser.GetSubSystemsByGroup().items()):
                options = [dict(typeID=choice, name=evetypes.GetName(choice),
                                flag=int(godma.GetTypeAttribute(choice, const.attributeSubSystemSlot)))
                           for choice, unused in sorted(choices)]
                catalogue.append(dict(groupID=group_id, name=evetypes.GetGroupNameByGroup(group_id),
                                      options=options, selected=selected[group_id]))
            wait_for(lambda: current_scene(wnd, type_id, selected), 'default modular scene')
            default_model = describe_model(current_scene(wnd, type_id, selected), type_id, selected)
            variant = selected.copy()
            first_group = catalogue[0]
            variant[first_group['groupID']] = next(option['typeID'] for option in first_group['options']
                                                   if option['typeID'] != first_group['selected'])
            alternative = variant[first_group['groupID']]
            entry = wait_for(lambda: next((node.panel for node in chooser.scroll.GetNodes()
                                            if node.itemID == alternative and node.panel is not None), None),
                             'alternate subsystem row')
            chooser.ClickEntry(entry)
            clicked = chooser.getSubSystems()
            switched_info = wait_for(lambda: ship_info(type_id), 'Ship Info after subsystem selection')
            click_updated_preview = current_scene(wnd, type_id, variant) is not None
            switched_info.Close()
            wnd._PreviewType(type_id, variant, None, False)
            wait_for(lambda: current_scene(wnd, type_id, variant), 'alternate modular scene')
            alternate_model = describe_model(current_scene(wnd, type_id, variant), type_id, variant)
            rows.append(dict(typeID=type_id, name=evetypes.GetName(type_id), groups=catalogue, shipInfo=routed,
                             defaultModel=default_model, alternateModel=alternate_model,
                             clickSelected=clicked.items(), clickUpdatedPreview=click_updated_preview,
                             alternateSelected=chooser.getSubSystems().items()))
        control = PreviewWnd.GetIfOpen()
        control._PreviewType(587, None, None, False)
        wait_for(lambda: current_scene(control, 587, {}), 'ordinary ship scene')
        return dict(station=session.stationid, hulls=rows, ordinaryTypeID=587,
                    pickerClosed=AssembleShip.GetIfOpen('PreviewSubSystems') is None)
    finally:
        for window in uicore.registry.GetWindows():
            if isinstance(window, ShipInfoWindow) and window.typeID in (29984, 29986, 29988, 29990):
                window.Close()
        PreviewWnd.CloseIfOpen()
        chooser = AssembleShip.GetIfOpen('PreviewSubSystems')
        if chooser is not None:
            chooser.Close()


result = observe()
