"""Capture native leaderboard and portrait input feedback without playing audio."""
import blue
import eveui
import eveui.audio
from pvpFilaments.client.event_window.leaderboard import LeaderboardListItem
from pvpFilaments.client.event_window.window import PVPFilamentEventWindow


def descendants(node, kind):
    for child in getattr(node, 'children', ()):
        if isinstance(child, kind):
            yield child
        for match in descendants(child, kind):
            yield match


def observe():
    if not session.stationid or PVPFilamentEventWindow.GetIfOpen():
        raise RuntimeError('Expected a docked pilot with Proving Grounds closed')
    service = sm.GetService('pvpFilamentSvc')
    event = service.GetMostRecentEvent()
    active_count = len(service.GetActiveEvents())
    original_active = service.GetActiveEvents
    service.GetActiveEvents = lambda: [event]
    try:
        window = PVPFilamentEventWindow.Open()
    finally:
        service.GetActiveEvents = original_active
    audio = eveui.audio.PlaySound
    fade, fade_out = eveui.fade, eveui.fade_out
    info = sm.GetService('info')
    show_info = info.ShowInfo
    try:
        blue.pyos.synchro.SleepWallclock(650)
        window._leaderboard.update_entries([dict(character_id=140000001, rank=1, wins=8)])
        for _ in xrange(30):
            found = [row for row in descendants(window._leaderboard, LeaderboardListItem)
                     if row._portrait.character_id]
            if found:
                break
            blue.pyos.synchro.SleepWallclock(100)
        else:
            raise RuntimeError('Expected a rendered leaderboard row')
        row = found[0]
        personal = next(descendants(window._character_statistics, eveui.CharacterPortrait))
        states = []
        sounds, info_targets, fades = [], [], []
        eveui.audio.PlaySound = lambda event: sounds.append(event)
        info.ShowInfo = lambda type_id, item_id: info_targets.append(item_id)
        eveui.fade = lambda widget, **kwargs: fades.append([kwargs['end_value'], kwargs['duration']])
        eveui.fade_out = lambda widget, **kwargs: fades.append([0, kwargs['duration']])
        for name, perform in (('row-enter', row.OnMouseEnter), ('row-click', row.OnClick),
                              ('row-exit', row.OnMouseExit), ('portrait-enter', row._portrait.OnMouseEnter),
                              ('personal-enter', personal.OnMouseEnter), ('personal-click', personal.OnClick)):
            del sounds[:]
            del info_targets[:]
            del fades[:]
            perform()
            states.append(dict(step=name, audio=list(sounds), targets=list(info_targets), fades=list(fades)))
        return dict(station=session.stationid, schedule=event['scheduleID'],
                    active=active_count, states=states)
    finally:
        eveui.audio.PlaySound = audio
        eveui.fade, eveui.fade_out = fade, fade_out
        info.ShowInfo = show_info
        window.Close()


result = observe()
