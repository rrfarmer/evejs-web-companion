"""Measure native leaderboard reads triggered by personal-rank notices."""
import blue
from pvpFilaments.client.event_window.window import PVPFilamentEventWindow
from pvpFilaments.common.util import GetEventID


def observe():
    if not session.stationid or PVPFilamentEventWindow.GetIfOpen():
        raise RuntimeError('Expected a docked pilot with Proving Grounds closed')
    service = sm.GetService('pvpFilamentSvc')
    past = service.GetMostRecentEvent()
    service.GetActiveEvents = lambda: [past]
    try:
        window = PVPFilamentEventWindow.Open()
    finally:
        del service.GetActiveEvents
    reads = []
    steps = []
    try:
        blue.pyos.synchro.SleepWallclock(750)
        event = service.GetAllEventDataByEventID()[GetEventID(past)]
        live_empty = event.statistics['rank'] == 0 and event.leaderboard == []
        def read(data):
            data.fetchingLeaderboard = True
            data.leaderboard = None
            reads.append([data.info.matchTypeID, data.info.scheduleID])
        service._FetchLeaderboard = read
        def stats(rank, action):
            service.OnPVPFilamentsCharacterStatistics(dict(matchTypeID=129, scheduleID=171,
                statistics=dict(rank=rank, wins=1, losses=2, draws=3)))
            steps.append(dict(action=action, rank=rank, reads=len(reads), pending=event.fetchingLeaderboard))
        def complete():
            service.OnPVPFilamentsLeaderboard(dict(matchTypeID=129, scheduleID=171, entries=[]))
        stats(105, 'from zero')
        complete()
        stats(107, 'outside')
        stats(98, 'into top 100')
        stats(97, 'while pending')
        complete()
        stats(97, 'same rank')
        stats(104, 'out of top 100')
        complete()
        stats(0, 'unranked')
        return dict(station=session.stationid, liveEmpty=live_empty, schedule=past['scheduleID'], steps=steps, reads=reads)
    finally:
        if '_FetchLeaderboard' in service.__dict__:
            del service._FetchLeaderboard
        window.Close()


result = observe()
