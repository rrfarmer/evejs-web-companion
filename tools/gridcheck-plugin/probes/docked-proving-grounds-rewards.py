"""Measure the authored Proving Grounds reward tiles and item actions."""
import blue
import evetypes
from eve.client.script.ui.control.itemIcon import ItemIcon
from pvpFilaments.client.event_window.reward_icon import RewardIcon
from pvpFilaments.client.event_window.window import PVPFilamentEventWindow

service = sm.GetService('pvpFilamentSvc')
past = service.GetMostRecentEvent()
if not past or not session.stationid:
    raise RuntimeError('Expected a docked observer with an authored event')
live_count = len(service.GetActiveEvents())
existing = PVPFilamentEventWindow.GetIfOpen()
service.GetActiveEvents = lambda: [past]
try:
    window = PVPFilamentEventWindow.Open()
finally:
    del service.GetActiveEvents

def descend(root):
    for child in getattr(root, 'children', []):
        yield child
        for nested in descend(child):
            yield nested

try:
    blue.synchro.SleepWallclock(150)
    entries = []
    origins = []
    for tile in descend(window):
        if isinstance(tile, RewardIcon):
            icon = next(node for node in tile.children if isinstance(node, ItemIcon))
            quantities = [node.text for node in descend(icon) if getattr(node, 'text', None)]
            menu = [str(row[0]) for row in icon.GetMenu() if row and isinstance(row, tuple)]
            drag = icon.GetDragData()[0]
            entries.append(dict(typeID=icon.typeID, title=evetypes.GetName(icon.typeID), quantities=quantities,
                                tile=[tile.width, tile.height], picture=[icon.width, icon.height], texture=icon.icon.texturePath,
                                menu=menu, dragType=drag.typeID, dragLabel=drag.label))
            origins.append(list(tile.GetAbsolute()[:2]))
    result = dict(station=session.stationid, schedule=window._controller._event_info['scheduleID'],
                  liveActive=live_count, entries=entries, origins=origins)
finally:
    if existing is None:
        window.Close()
