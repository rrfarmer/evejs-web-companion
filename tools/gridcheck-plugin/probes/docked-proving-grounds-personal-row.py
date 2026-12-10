"""Measure native Proving Grounds handling of the personal leaderboard row."""
from carbonui.primitives.container import Container
from pvpFilaments.client.event_window.character_statistics import CharacterStatistics
from pvpFilaments.client.event_window.leaderboard import Leaderboard
from pvpFilaments.client.pvpFilamentSvc import EventData
from pvpFilaments.common.util import GetEventID


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    service = sm.GetService('pvpFilamentSvc')
    past = service.GetMostRecentEvent()
    if past['scheduleID'] != 171:
        raise RuntimeError('Expected schedule 171')
    active_count = len(service.GetActiveEvents())
    fields = ('rank', 'wins', 'losses', 'draws')
    pilot, peer, other = session.charid, 140000001, 140000002
    cases = (
        ('append-personal', [(peer, 1), (other, 103), (pilot, 117)]),
        ('personal-in-list', [(peer, 1), (pilot, 117), (other, 103)]),
        ('personal-in-top', [(peer, 1), (pilot, 4)]),
        ('no-personal', [(other, 103), (peer, 1)]),
    )
    # Use the native handlers with a private EventData so outstanding live notifications cannot replace a fixture.
    cls = type(service)
    replay = cls.__new__(cls)
    event = EventData(past)
    replay.GetAllEventDataByEventID = lambda: {GetEventID(past): event}
    left = Container(parent=uicore.layer.main, width=376, height=100)
    right = Container(parent=uicore.layer.main, width=376, height=245, left=376)
    try:
        cards = CharacterStatistics(parent=left)
        leaderboard = Leaderboard(parent=right)
        replay.onCharacterStatisticsChanged = lambda: cards.update_statistics(event.statistics)
        replay.onLeaderboardChanged = lambda: leaderboard.update_entries(event.leaderboard)
        replay.OnPVPFilamentsCharacterStatistics(dict(matchTypeID=129, scheduleID=171,
            statistics=dict(rank=105, wins=8, losses=3, draws=1)))
        steps = []
        for step, rows in cases:
            replay.OnPVPFilamentsLeaderboard(dict(matchTypeID=129, scheduleID=171,
                entries=[dict(character_id=character_id, rank=rank, wins=10-index)
                         for index, (character_id, rank) in enumerate(rows)]))
            shown = [unicode(getattr(cards, '_' + key)._value_label.text) for key in fields]
            visible = [('self' if row['character_id'] == pilot else 'peer' if row['character_id'] == peer else 'other',
                        row['rank'], row['wins']) for row in leaderboard.list.data]
            steps.append(dict(step=step, cards=shown, rows=visible))
        return dict(station=session.stationid, schedule=171, activeCount=active_count, steps=steps)
    finally:
        right.Close()
        left.Close()


result = observe()
