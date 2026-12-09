"""Observe and cancel the native undock warning for a station standings restriction."""
import blue
import uthread2
from carbonui import const as uiconst
from eve.client.script.ui.station import undockQuestions
from eve.common.lib import appConst
from evestations.standingsrestriction import get_station_standings_restriction


def labels(parent):
    text = getattr(parent, 'text', None)
    if isinstance(text, basestring) and text.strip():
        yield unicode(text)
    for child in list(getattr(parent, 'children', []) or []):
        for value in labels(child):
            yield value


def observe():
    dock = session.stationid
    if not dock or uicore.registry.GetModalWindow():
        raise RuntimeError('Dock at an NPC station with no modal open')
    restriction = get_station_standings_restriction(appConst.stationServiceDocking, dock, session.charid)
    if not restriction:
        raise RuntimeError('The pilot meets the current station docking requirement')
    observation = {}

    def answer():
        for attempt in xrange(80):
            modal = uicore.registry.GetModalWindow()
            if modal and getattr(modal, 'msgKey', None) == 'AskUndockStandingsRestriction':
                try:
                    observation.update(key=modal.msgKey, labels=list(labels(modal)),
                                       caption=next(labels(modal.topParent), None),
                                       body=unicode(modal._message_label.text))
                finally:
                    modal.SetModalResult(uiconst.ID_NO)
                return
            blue.synchro.SleepWallclock(100)

    uthread2.start_tasklet(answer)
    permitted = undockQuestions.IsOkToUndockStandingsRestriction()
    return dict(pilot=session.charid, station=dock, system=session.solarsystemid2,
                restriction=restriction, retained=session.stationid == dock,
                permitted=bool(permitted), prompt=observation)


result = observe()
