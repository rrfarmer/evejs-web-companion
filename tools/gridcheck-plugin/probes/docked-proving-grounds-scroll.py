"""Measure separate description and standings scrollports on the active event layout."""
import blue
import eveui
from pvpFilaments.client.event_window.window import PVPFilamentEventWindow


def walk(node):
    for child in getattr(node, 'children', ()):
        yield child
        for descendant in walk(child):
            yield descendant


def rect(node):
    return list(node.GetAbsolute())


def observe():
    if not session.stationid or PVPFilamentEventWindow.GetIfOpen():
        raise RuntimeError('Expected a docked pilot with the Proving Grounds window closed')
    service = sm.GetService('pvpFilamentSvc')
    event = service.GetMostRecentEvent()
    active_count = len(service.GetActiveEvents())
    service.GetActiveEvents = lambda: [event]
    try:
        window = PVPFilamentEventWindow.Open()
    finally:
        del service.GetActiveEvents
    try:
        blue.pyos.synchro.SleepWallclock(650)
        board = window._leaderboard.list
        right = next(node for node in walk(window) if node.width == 376 and board in list(walk(node)))
        left = next(node for node in walk(window) if node.width == 504)
        description = next(node for node in walk(left) if isinstance(node, eveui.ScrollContainer))
        board.data = [dict(character_id=(140000001 if rank % 2 else 140000003), rank=rank, wins=31 - rank)
                      for rank in xrange(1, 21)]
        blue.pyos.synchro.SleepWallclock(300)
        before = dict(window=rect(window), left=rect(left), right=rect(right),
                      board=rect(board), description=rect(description), fraction=board.GetPositionVertical())
        board.ScrollToVertical(1.0)
        blue.pyos.synchro.SleepWallclock(350)
        after = dict(window=rect(window), left=rect(left), right=rect(right),
                     board=rect(board), description=rect(description), fraction=board.GetPositionVertical())
        return dict(station=session.stationid, schedule=event['scheduleID'], activeCount=active_count,
                    count=len(board.data), rowStep=board._item_height, before=before, after=after)
    finally:
        window.Close()


result = observe()
