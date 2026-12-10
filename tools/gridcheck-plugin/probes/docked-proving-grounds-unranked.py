"""Replay a rank-zero statistics refresh through the native Proving Grounds service."""
import blue
from pvpFilaments.client.event_window.window import PVPFilamentEventWindow
from pvpFilaments.common.util import GetEventID


def observe():
    if not session.stationid or PVPFilamentEventWindow.GetIfOpen():
        raise RuntimeError('Expected a docked pilot with Proving Grounds closed')
    service = sm.GetService('pvpFilamentSvc')
    past = service.GetMostRecentEvent()
    active = len(service.GetActiveEvents())
    service.GetActiveEvents = lambda: [past]
    try:
        window = PVPFilamentEventWindow.Open()
    finally:
        del service.GetActiveEvents
    try:
        blue.pyos.synchro.SleepWallclock(750)
        event = service.GetAllEventDataByEventID()[GetEventID(past)]
        live_empty = event.statistics and event.statistics['rank'] == 0 and event.leaderboard == []
        widget = window._character_statistics
        fields = ('rank', 'wins', 'losses', 'draws')
        def snapshot():
            blue.pyos.synchro.SleepWallclock(60)
            return dict(raw=[event.statistics[key] for key in fields],
                        shown=[unicode(getattr(widget, '_' + key)._value_label.text) for key in fields])
        def stats(rank, wins, losses, draws):
            event.fetchingLeaderboard = True
            service.OnPVPFilamentsCharacterStatistics(dict(matchTypeID=129, scheduleID=171,
                statistics=dict(rank=rank, wins=wins, losses=losses, draws=draws)))
        empty = snapshot()
        stats(4, 8, 3, 1)
        ranked = snapshot()
        stats(0, 1, 2, 3)
        unranked = snapshot()
        service.OnPVPFilamentsLeaderboard(dict(matchTypeID=129, scheduleID=171,
            entries=[dict(character_id=session.charid, rank=2, wins=1)]))
        restored = snapshot()
        return dict(station=session.stationid, schedule=past['scheduleID'], active=active,
                    empty=empty, ranked=ranked, unranked=unranked, restored=restored, liveEmpty=bool(live_empty))
    finally:
        window.Close()


result = observe()
