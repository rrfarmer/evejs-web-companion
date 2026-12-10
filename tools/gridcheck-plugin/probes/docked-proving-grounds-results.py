"""Measure docked Proving Grounds standings with two projected ranked pilots."""
import blue
import eveui
from pvpFilaments.client.event_window.leaderboard import LeaderboardListItem
from pvpFilaments.client.event_window.window import PVPFilamentEventWindow


def descendants(node, kind):
    for child in getattr(node, 'children', ()):
        if isinstance(child, kind):
            yield child
        for match in descendants(child, kind):
            yield match


def dimensions(node):
    return [node.width, node.height]


def menu_labels(widget):
    labels = []
    for entry in widget.GetMenu():
        if not entry:
            continue
        label = entry[0] if isinstance(entry, (tuple, list)) else entry
        path = label.GetLabelPath() if hasattr(label, 'GetLabelPath') else getattr(label, 'labelPath', label)
        labels.append(unicode(path))
    return labels


def observe():
    if not session.charid or not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    service = sm.GetService('pvpFilamentSvc')
    event = service.GetMostRecentEvent()
    active_count = len(service.GetActiveEvents())
    service.GetActiveEvents = lambda: [event]
    try:
        window = PVPFilamentEventWindow.Open()
    finally:
        del service.GetActiveEvents
    try:
        if event['scheduleID'] != 171:
            raise RuntimeError('Expected authored schedule 171')
        blue.pyos.synchro.SleepWallclock(650)
        statistics = window._character_statistics
        personal = next(descendants(statistics, eveui.CharacterPortrait))
        cards = [getattr(statistics, key) for key in ('_rank', '_wins', '_losses', '_draws')]
        empty = [unicode(card._value_label.text) for card in cards]
        statistics.update_statistics(dict(rank=4, wins=3, losses=4, draws=1))
        window._leaderboard.update_entries([
            dict(character_id=140000001, rank=1, wins=8),
            dict(character_id=140000003, rank=4, wins=3),
        ])
        for _ in xrange(30):
            blue.pyos.synchro.SleepWallclock(100)
            found = [row for row in descendants(window._leaderboard, LeaderboardListItem)
                     if row._portrait.character_id]
            if len(found) == 2:
                break
        if len(found) != 2:
            raise RuntimeError('Expected two rendered leaderboard entries')
        calls = []
        info = sm.GetService('info')
        def record(typeID, itemID):
            calls.append(itemID)
        info.ShowInfo = record
        try:
            found[0].OnClick()
            personal.OnClick()
        finally:
            del info.ShowInfo
        entries = [dict(rank=int(row._rank.text), name=unicode(row._character_name.text),
                        wins=unicode(row._score.text), height=row.height, gap=row.padBottom,
                        portrait=dimensions(row._portrait), pilot=row._portrait.character_id, menu=menu_labels(row),
                        dragPilot=row._portrait.GetDragData()[0].charID)
                   for row in found]
        return dict(pilot=session.charid, station=session.stationid, schedule=event['scheduleID'],
                    activeCount=active_count, entries=entries, personal=dimensions(personal),
                    personalMenu=menu_labels(personal), personalDragPilot=personal.GetDragData()[0].charID,
                    cards=[dimensions(card) for card in cards],
                    headers=[card.children[1].height for card in cards], empty=empty,
                    values=[unicode(card._value_label.text) for card in cards], showInfo=calls)
    finally:
        window.Close()


result = observe()
