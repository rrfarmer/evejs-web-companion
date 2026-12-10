"""Measure the upcoming-date caption on the native Proving Grounds past-results view."""
import blue
import datetime
import eveui
from localization import GetByLabel
from pvpFilaments.client.event_window.window import PVPFilamentEventWindow


def walk(node):
    for child in getattr(node, 'children', ()):
        yield child
        for descendant in walk(child):
            yield descendant


def observe():
    if not session.stationid or PVPFilamentEventWindow.GetIfOpen():
        raise RuntimeError('Expected a docked pilot with Proving Grounds closed')
    service = sm.GetService('pvpFilamentSvc')
    live_active = len(service.GetActiveEvents())
    live_next = service.GetNextEventDate()
    past = service.GetMostRecentEvent()
    upcoming = datetime.date(2026, 12, 12)
    # A QA record avoids the native empty-list constructor error; it is filtered from public events.
    service.GetActiveEvents = lambda: [dict(QA=1)]
    service.GetNextEventDate = lambda: upcoming
    try:
        window = PVPFilamentEventWindow.Open()
        try:
            blue.pyos.synchro.SleepWallclock(450)
            chrome = [node for node in walk(window) if isinstance(node, eveui.EveCaptionLarge)]
            expected = GetByLabel('UI/PVPFilament/EventWindow/InactiveWindowWithDate')
            heading = next(node for node in chrome if expected in node.text)
            date = next(node for node in chrome if unicode(upcoming) in node.text)
            results = GetByLabel('UI/PVPFilament/EventWindow/FinalResults')
            return dict(station=session.stationid, schedule=past['scheduleID'], liveActive=live_active,
                        liveNext=unicode(live_next) if live_next is not None else None,
                        heading=unicode(expected), date=unicode(upcoming), padding=heading.padTop,
                        separate=heading is not date and heading.parent is date.parent,
                        past=not window._controller.is_any_event_active,
                        results=unicode(results), title=unicode(window._controller.event_title))
        finally:
            window.Close()
    finally:
        del service.GetActiveEvents
        del service.GetNextEventDate


result = observe()
