"""The docked Station Services window's Agents list: where its rows sit against its scrollbar. The native pilot moved by its
GM slash (/tr me 60003754, a station with agents) and, docked there with the lobby open, the Agents tab selected (the saved
stationsLobbyTabs tab selected again after); read at the window's own height and again with the window made 560 high so the
list scrolls (its height set back after): under the agents panel the first displayed Scrollbar, its parent, that parent's
__clipper and the first AgentEntry rows (rect relative to the window). Then the pilot moved back (/tr me 60003760)."""
import blue

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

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
    out = {'home': session.stationid}
    try:
        out['to'] = str(safe(lambda: slash.SlashCmd('/tr me 60003754')))[:80]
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
        saved = safe(lambda: settings.user.ui.Get('stationsLobbyTabs', None))
        height = wnd.height
        out['saved'] = str(saved)
        def find(o, test, depth=0, limit=26):
            if depth > limit:
                return None
            if test(o):
                return o
            for c in (getattr(o, 'children', None) or []):
                got = find(c, test, depth + 1, limit)
                if got is not None:
                    return got
            return None
        def read():
            wl, wt, ww, wh = wnd.GetAbsolute()
            def rect(o):
                r = safe(lambda: o.GetAbsolute())
                return [r[0] - wl, r[1] - wt, r[2], r[3]] if isinstance(r, tuple) else r
            got = {'win': [ww, wh]}
            first = find(wnd, lambda o: isinstance(o, AgentEntry))
            # the scroll holding the entries: the nearest ancestor with a displayed Scrollbar child
            p = first.parent if first is not None else None
            scroll = None
            while p is not None and scroll is None:
                bars = [c for c in (getattr(p, 'children', None) or []) if type(c).__name__ == 'Scrollbar']
                if bars:
                    scroll = p
                    got['bar'] = [rect(bars[0]), getattr(bars[0], 'display', None)]
                p = getattr(p, 'parent', None)
            got['scroll'] = [type(scroll).__name__, rect(scroll)] if scroll is not None else None
            clip = find(scroll, lambda o: getattr(o, 'name', '') == '__clipper', limit=3) if scroll is not None else None
            got['clipper'] = rect(clip) if clip is not None else None
            rows = []
            def walk(o, d=0):
                if d > 26 or len(rows) >= 3:
                    return
                if isinstance(o, AgentEntry):
                    mission = getattr(o.sr, 'missionLabel', None)
                    rows.append([rect(o), rect(mission) if mission is not None else None, str(getattr(mission, 'text', ''))[:40]])
                    return
                for c in (getattr(o, 'children', None) or []):
                    walk(c, d + 1)
            walk(wnd)
            got['rows'] = rows
            return got
        try:
            wnd._tabs.SelectByID('agentsPanel')
            blue.synchro.SleepWallclock(5000)
            out['tall'] = read()
            wnd.height = 560
            blue.synchro.SleepWallclock(2500)
            out['short'] = read()
        finally:
            safe(lambda: setattr(wnd, 'height', height))
            blue.synchro.SleepWallclock(1000)
            if saved and not str(saved).startswith('error'):
                safe(lambda: wnd._tabs.SelectByID(saved))
    finally:
        out['back'] = str(safe(lambda: slash.SlashCmd('/tr me 60003760')))[:80]
        out['returned'] = wait_for(lambda: session.stationid == 60003760, tries=60)
        blue.synchro.SleepWallclock(2000)
    return out

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
