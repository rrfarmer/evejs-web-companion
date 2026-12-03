"""The docked Station Services window's Agents tab at a station with agents: the native pilot moved by its GM slash
(/tr me 60003754) and, once docked there with the lobby open, the Agents tab selected (the saved stationsLobbyTabs tab
selected again after); the AgentsPanel's scroll entries walked - each Header's label and each AgentEntry's place relative to
the window, its picture sprite, its labels (name, level, location, mission, timer: text, place, font size, colour) and its
AgentConversationIcon (place, icon texture, colour) - then the pilot moved back (/tr me 60003760) before the probe ends."""
import blue

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def text(v):
    try:
        return unicode(v)[:70].encode('utf-8')
    except Exception:
        return str(v)[:70]

def wait_for(test, tries=40, step=500):
    for _ in xrange(tries):
        if safe(test) is True:
            return True
        blue.synchro.SleepWallclock(step)
    return False

def measure():
    from eve.client.script.ui.shared.dockedUI.lobbyWnd import LobbyWnd
    from eve.client.script.ui.shared.userentry import AgentEntry
    slash = sm.RemoteSvc('slash')
    home = session.stationid
    out = {'home': home}
    try:
        out['to'] = text(safe(lambda: slash.SlashCmd('/tr me 60003754')))
        out['arrived'] = wait_for(lambda: session.stationid == 60003754, tries=60)
        blue.synchro.SleepWallclock(4000)
        wnd = None
        for _ in xrange(40):
            wnd = LobbyWnd.GetIfOpen()
            if wnd is not None and not wnd.destroyed:
                break
            blue.synchro.SleepWallclock(500)
        if wnd is None:
            out['fixtureError'] = 'no lobby window'
            return out
        wl, wt, ww, wh = wnd.GetAbsolute()
        out['rect'] = [wl, wt, ww, wh]
        saved = safe(lambda: settings.user.ui.Get('stationsLobbyTabs', None))
        out['saved'] = str(saved)
        def rect(o):
            r = safe(lambda: o.GetAbsolute())
            return [r[0] - wl, r[1] - wt, r[2], r[3]] if isinstance(r, tuple) else r
        try:
            wnd._tabs.SelectByID('agentsPanel')
            blue.synchro.SleepWallclock(5000)
            entries = []
            def walk(o, d=0):
                if d > 24 or len(entries) >= 12:
                    return
                n = type(o).__name__
                if n in ('Header', 'ListGroup') or isinstance(o, AgentEntry):
                    row = {'cls': n, 'rect': rect(o)}
                    if isinstance(o, AgentEntry):
                        labels = []
                        for key in ('namelabel', 'levelLabel', 'timerLabel', 'missionLabel'):
                            lab = getattr(o.sr, key, None)
                            if lab is not None:
                                labels.append([key, text(getattr(lab, 'text', '')), rect(lab), getattr(lab, 'fontsize', None),
                                               str(safe(lambda: [round(v, 3) for v in lab.GetRGBA()])), getattr(lab, 'display', None)])
                        loc = getattr(o, 'locationLabel', None)
                        if loc is not None:
                            labels.append(['locationLabel', text(getattr(loc, 'text', '')), rect(loc), getattr(loc, 'fontsize', None)])
                        row['labels'] = labels
                        pic = getattr(o.sr, 'pic', None)
                        row['pic'] = [rect(pic), text(safe(lambda: pic.texturePath))[-50:]] if pic is not None else None
                        btn = getattr(o, 'agentChatBtn', None)
                        if btn is not None:
                            icon = getattr(btn, 'icon', None)
                            row['chat'] = [rect(btn), text(safe(lambda: icon.texturePath))[-50:] if icon is not None else None,
                                           str(safe(lambda: [round(v, 3) for v in icon.GetRGBA()])) if icon is not None else None, text(safe(lambda: btn.GetHint()))]
                    else:
                        lab = getattr(o, 'sr', None) and getattr(o.sr, 'label', None)
                        row['label'] = text(getattr(lab, 'text', '')) if lab is not None else None
                    entries.append(row)
                    return
                for c in (getattr(o, 'children', None) or []):
                    walk(c, d + 1)
            walk(wnd)
            out['entries'] = entries
        finally:
            if saved and not str(saved).startswith('error'):
                safe(lambda: wnd._tabs.SelectByID(saved))
    finally:
        out['back'] = text(safe(lambda: slash.SlashCmd('/tr me 60003760')))
        out['returned'] = wait_for(lambda: session.stationid == 60003760, tries=60)
        blue.synchro.SleepWallclock(2000)
    return out

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
