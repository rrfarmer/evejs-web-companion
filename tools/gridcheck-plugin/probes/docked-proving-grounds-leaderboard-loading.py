"""Measure native Proving Grounds loading, settled and retained leaderboard rows."""
import blue
from pvpFilaments.client.event_window.window import PVPFilamentEventWindow


def observe():
    if not session.stationid or PVPFilamentEventWindow.GetIfOpen():
        raise RuntimeError('Expected a docked pilot with Proving Grounds closed')
    service = sm.GetService('pvpFilamentSvc')
    event = service.GetMostRecentEvent()
    prior_active = service.GetActiveEvents
    service.GetActiveEvents = lambda: [event]
    try:
        window = PVPFilamentEventWindow.Open()
    finally:
        service.GetActiveEvents = prior_active
    try:
        board = window._leaderboard
        for _ in xrange(25):
            blue.pyos.synchro.SleepWallclock(100)
            if not board._loading_wheel and service.GetLeaderboard(event) == []:
                break
        else:
            raise RuntimeError('Expected the empty live leaderboard')
        steps = []

        def snapshot(step):
            wheel = board._loading_wheel
            center = None
            size = None
            if wheel:
                x, y, width, height = wheel.GetAbsolute()
                left, top, board_width, board_height = board.GetAbsolute()
                center = [x + width / 2.0 - left - board_width / 2.0,
                          y + height / 2.0 - top - board_height / 2.0]
                size = [width, height]
            steps.append(dict(step=step, count=len(board.list.data), size=size, center=center))

        snapshot('live-empty')
        board.update_entries(None)
        snapshot('initial-pending')
        board.update_entries([dict(character_id=140000001, rank=1, wins=5),
                              dict(character_id=140000002, rank=2, wins=3)])
        snapshot('populated')
        prior_fetch = service._FetchLeaderboard
        def hold(data):
            data.fetchingLeaderboard = True
            data.leaderboard = None

        service._FetchLeaderboard = hold
        try:
            service.OnPVPFilamentsCharacterStatistics(dict(matchTypeID=event['matchTypeID'],
                scheduleID=event['scheduleID'], statistics=dict(rank=5, wins=1, losses=2, draws=3)))
            snapshot('rank-refresh')
        finally:
            service._FetchLeaderboard = prior_fetch
        board.update_entries(None)
        snapshot('retained-pending')
        service.OnPVPFilamentsLeaderboard(dict(matchTypeID=event['matchTypeID'], scheduleID=event['scheduleID'], entries=[]))
        snapshot('settled-empty')
        return dict(station=session.stationid, schedule=event['scheduleID'], steps=steps)
    finally:
        window.Close()


result = observe()
