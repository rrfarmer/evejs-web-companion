"""Measure standings cache reads across docked Proving Grounds reopen."""
import blue
from pvpFilaments.client.event_window.window import PVPFilamentEventWindow
from pvpFilaments.common.util import GetEventID


def observe():
    if not session.stationid or PVPFilamentEventWindow.GetIfOpen():
        raise RuntimeError('Expected a docked pilot with Proving Grounds closed')
    service = sm.GetService('pvpFilamentSvc')
    past = service.GetMostRecentEvent()
    service.GetActiveEvents = lambda: [past]
    data = service.GetAllEventDataByEventID()[GetEventID(past)]
    original_fetch = service._FetchLeaderboard
    original_stats = service.GetCharacterStatistics
    reads = dict(board=0, stats=0)
    steps = []

    def leaderboard(event):
        reads['board'] += 1
        return original_fetch(event)

    def statistics(event):
        if not data.statistics and not data.fetchingStatistics:
            reads['stats'] += 1
        return original_stats(event)

    def visit():
        window = PVPFilamentEventWindow.Open()
        try:
            for _ in xrange(80):
                blue.pyos.synchro.SleepWallclock(50)
                if data.statistics is not None and data.leaderboard is not None and not data.fetchingLeaderboard:
                    break
            else:
                raise RuntimeError('Expected live statistics and leaderboard notifications')
            steps.append(dict(reads=dict(reads), rank=data.statistics['rank'], count=len(data.leaderboard)))
        finally:
            window.Close()

    try:
        service._FetchLeaderboard = leaderboard
        service.GetCharacterStatistics = statistics
        visit()
        visit()
        data.leaderboardFetchTime = blue.os.GetWallclockTime() - 610000000L
        visit()
        return dict(station=session.stationid, schedule=past['scheduleID'], steps=steps)
    finally:
        del service.GetActiveEvents
        del service._FetchLeaderboard
        del service.GetCharacterStatistics


result = observe()