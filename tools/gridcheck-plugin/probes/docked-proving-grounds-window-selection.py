"""Measure native Proving Grounds reopen and filament-switch behavior while docked."""
from pvpFilaments.client.event_window.window import PVPFilamentEventWindow
from utillib import KeyVal


def observe():
    if not session.stationid or PVPFilamentEventWindow.GetIfOpen():
        raise RuntimeError('Expected a docked pilot with Proving Grounds closed')
    service = sm.GetService('pvpFilamentSvc')
    live = len(service.GetActiveEvents())
    first = service.GetMostRecentEvent()
    other = min((event for event in service.GetAllEvents() if event['filamentTypeID'] != first['filamentTypeID']),
                key=lambda event: event['scheduleID'])
    second = KeyVal(other)
    second.QA = True
    service.GetActiveEvents = lambda: [second, first]
    states = []

    def record(step, window, previous):
        states.append(dict(step=step, typeID=window._controller.filament_type_id,
                           same=window is previous, minimized=bool(window.IsMinimized())))

    try:
        original = PVPFilamentEventWindow.Open()
        record('activities', original, None)
        original.Minimize()
        record('same-filament', PVPFilamentEventWindow.Open(filament_type_id=first['filamentTypeID']), original)
        replacement = PVPFilamentEventWindow.Open(filament_type_id=second['filamentTypeID'])
        record('switch-filament', replacement, original)
        replacement.Minimize()
        record('restore-activities', PVPFilamentEventWindow.Open(), replacement)
        replacement.CloseByUser()
        record('fresh-activities', PVPFilamentEventWindow.Open(), replacement)
        return dict(station=session.stationid, liveActive=live, states=states, first=first['scheduleID'],
                    second=second['scheduleID'])
    finally:
        PVPFilamentEventWindow.CloseIfOpen()
        del service.GetActiveEvents


result = observe()
