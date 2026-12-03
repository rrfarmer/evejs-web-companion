"""The docked Station Services window's Hangars Items list (StationItems): where its scroll, clipper, rows and Scrollbar sit,
scrolling or not. The Hangars tab selected (the saved stationsLobbyTabs tab selected again after), the InventoryPanel's Items
tab - index 1 - (the read index selected again), the view mode left as it is; under the shown StationItems container the
__clipper, its parent (the scroll), any Scrollbar child of that scroll (rect, display) and the clipper content's first 4
displayed children (class, rect relative to the window). Read at the window's height and with the window made 560 high (set
back after). Nothing is scrolled, clicked or changed."""
import blue

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def measure():
    from eve.client.script.ui.shared.dockedUI.lobbyWnd import LobbyWnd
    from eve.client.script.ui.shared.dockedUI.inventory import InventoryPanel
    wnd = None
    for _ in xrange(30):
        wnd = LobbyWnd.GetIfOpen()
        if wnd is not None and not wnd.destroyed:
            break
        blue.synchro.SleepWallclock(500)
    if wnd is None:
        return {'fixtureError': 'no lobby window'}
    def find(o, test, depth=0, limit=26):
        if depth > limit or o is None:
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
        def rect(x):
            r = safe(lambda: x.GetAbsolute())
            return [r[0] - wl, r[1] - wt, r[2], r[3]] if isinstance(r, tuple) else r
        got = {'win': [ww, wh]}
        cont = find(wnd, lambda o: type(o).__name__ == 'StationItems' and getattr(o, 'display', True), limit=18)
        got['viewMode'] = str(getattr(cont, 'viewMode', None)) if cont is not None else None
        clip = find(cont, lambda o: getattr(o, 'name', '') == '__clipper' and getattr(o, 'display', True))
        scroll = getattr(clip, 'parent', None) if clip is not None else None
        got['clipper'] = rect(clip) if clip is not None else None
        got['scroll'] = [type(scroll).__name__, rect(scroll)] if scroll is not None else None
        bars = [c for c in (getattr(scroll, 'children', None) or []) if type(c).__name__ == 'Scrollbar']
        got['bar'] = [rect(bars[0]), getattr(bars[0], 'display', None)] if bars else None
        content = (getattr(clip, 'children', None) or [None])[0] if clip is not None else None
        got['content'] = rect(content) if content is not None else None
        kids = [c for c in (getattr(content, 'children', None) or []) if getattr(c, 'display', True)]
        if len(kids) == 1:
            kids = [c for c in (getattr(kids[0], 'children', None) or []) if getattr(c, 'display', True)]
        got['count'] = len(kids)
        got['rows'] = [[type(c).__name__, rect(c)] for c in kids[:4]]
        return got
    saved = safe(lambda: settings.user.ui.Get('stationsLobbyTabs', None))
    height = wnd.height
    out = {}
    try:
        wnd._tabs.SelectByID('inventoryPanel')
        blue.synchro.SleepWallclock(2000)
        panel = find(wnd, lambda o: isinstance(o, InventoryPanel), limit=12)
        inner = safe(lambda: panel._tabs.GetSelectedIdx()) if panel is not None else None
        try:
            if panel is not None:
                panel._tabs.SelectByIdx(1)
                blue.synchro.SleepWallclock(2500)
            out['tall'] = read()
            wnd.height = 560
            blue.synchro.SleepWallclock(2500)
            out['short'] = read()
        finally:
            safe(lambda: setattr(wnd, 'height', height))
            blue.synchro.SleepWallclock(800)
            if panel is not None and isinstance(inner, int):
                safe(lambda: panel._tabs.SelectByIdx(inner))
    finally:
        if saved and not str(saved).startswith('error'):
            safe(lambda: wnd._tabs.SelectByID(saved))
    return dict(station=session.stationid, saved=str(saved), out=out)

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
