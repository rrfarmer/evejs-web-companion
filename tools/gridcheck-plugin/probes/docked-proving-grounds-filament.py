"""Read the featured filament's dimensions and item actions in Proving Grounds."""
import blue
from carbonui.control.button import Button
from eve.client.script.ui.control.itemIcon import ItemIcon
from pvpFilaments.client.event_window.window import PVPFilamentEventWindow


def walk(node):
    for child in getattr(node, 'children', ()):
        yield child
        for descendant in walk(child):
            yield descendant


def menu_label(entry):
    label = entry[0] if isinstance(entry, (list, tuple)) else entry
    if hasattr(label, 'GetLabelPath'):
        return label.GetLabelPath()
    return getattr(label, 'labelPath', label)


def observe():
    if not session.stationid or PVPFilamentEventWindow.GetIfOpen():
        raise RuntimeError('Expected a docked pilot with Proving Grounds closed')
    service = sm.GetService('pvpFilamentSvc')
    event = service.GetMostRecentEvent()
    active_count = len(service.GetActiveEvents())
    service.GetActiveEvents = lambda: [event]
    try:
        window = PVPFilamentEventWindow.Open()
    finally:
        del service.GetActiveEvents
    try:
        blue.pyos.synchro.SleepWallclock(450)
        icon = next(node for node in walk(window) if isinstance(node, ItemIcon) and node.width == 64
                    and node.typeID == event['filamentTypeID'])
        button = next(node for node in walk(icon.parent) if isinstance(node, Button))
        info = sm.GetService('info')
        market = sm.GetService('marketutils')
        calls = {}
        info.ShowInfo = lambda typeID, itemID, **kwargs: calls.update(info=[typeID, itemID])
        market.ShowMarketDetails = lambda typeID: calls.update(market=typeID)
        try:
            icon.OnClick()
            button.OnClick()
        finally:
            del info.ShowInfo
            del market.ShowMarketDetails
        drop = icon.GetDragData()[0]
        return dict(station=session.stationid, schedule=event['scheduleID'], activeCount=active_count,
                    typeID=icon.typeID, icon=list(icon.GetAbsoluteSize()), panelHeight=icon.parent.parent.height,
                    image=icon.icon.texturePath, hint=unicode(icon.GetHint()),
                    menu=[unicode(menu_label(entry)) for entry in icon.GetMenu() if entry], calls=calls,
                    dragType=drop.typeID, dragName=unicode(drop.label))
    finally:
        window.Close()


result = observe()
