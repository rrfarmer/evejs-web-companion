"""Measure the native rule, restriction, and reward help controls on a docked event."""
import blue
from eve.client.script.ui.shared.agencyNew.ui.common.descriptionIcon import DescriptionIconLabel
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
    controls = []
    for node in descend(window):
        if isinstance(node, DescriptionIconLabel):
            icon = node.descriptionIcon
            controls.append(dict(label=node.text, hint=icon.hint, size=[icon.width, icon.height], icon=icon.iconPath))
    result = dict(station=session.stationid, schedule=window._controller._event_info['scheduleID'],
                  liveActive=live_count, hints=controls)
finally:
    if existing is None:
        window.Close()
