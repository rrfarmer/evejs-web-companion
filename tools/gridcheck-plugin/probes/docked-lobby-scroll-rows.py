"""The docked Station Services window's Hangars Ships list: where its rows sit against its scrollbar. The Hangars tab selected
(the saved stationsLobbyTabs tab selected again after), the InventoryPanel's Ships tab (the read index selected again), the view
mode left as it is; then, under the panel, the first displayed Scrollbar's rect and the first 4 displayed children of the
scroll's content (class, name, rect relative to the window) with each one's first-level children (their right edges), and the
scroll's clipper rect. Nothing is scrolled, clicked or changed."""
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
    wl, wt, ww, wh = wnd.GetAbsolute()
    def find(o, test, depth=0, limit=24):
        if depth > limit:
            return None
        if test(o):
            return o
        for c in (getattr(o, 'children', None) or []):
            got = find(c, test, depth + 1, limit)
            if got is not None:
                return got
        return None
    def rect(x):
        r = safe(lambda: x.GetAbsolute())
        return [r[0] - wl, r[1] - wt, r[2], r[3]] if isinstance(r, tuple) else r
    saved = safe(lambda: settings.user.ui.Get('stationsLobbyTabs', None))
    out = {}
    try:
        wnd._tabs.SelectByID('inventoryPanel')
        blue.synchro.SleepWallclock(2000)
        panel = find(wnd, lambda o: isinstance(o, InventoryPanel), limit=12)
        inner = safe(lambda: panel._tabs.GetSelectedIdx()) if panel is not None else None
        try:
            if panel is not None:
                panel._tabs.SelectByIdx(0)
                blue.synchro.SleepWallclock(2000)
            cont = find(wnd, lambda o: type(o).__name__ == 'StationShips' and getattr(o, 'display', True), limit=18)
            out['viewMode'] = str(getattr(cont, 'viewMode', None)) if cont is not None else None
            root = cont or panel or wnd
            bar = find(root, lambda o: type(o).__name__ == 'Scrollbar' and getattr(o, 'display', True), limit=22)
            out['bar'] = [type(bar).__name__, rect(bar)] if bar is not None else None
            scroll = bar.parent if bar is not None else None
            out['scroll'] = [type(scroll).__name__, rect(scroll)] if scroll is not None else None
            clip = find(scroll, lambda o: type(o).__name__ in ('ScrollClipper', 'Clipper') or getattr(o, 'name', '') in ('__clipper', 'clipCont'), limit=4) if scroll is not None else None
            out['clipper'] = [type(clip).__name__, str(getattr(clip, 'name', '')), rect(clip)] if clip is not None else None
            content = (getattr(clip, 'children', None) or [None])[0] if clip is not None else None
            out['content'] = [type(content).__name__, rect(content)] if content is not None else None
            rows = []
            # the content's displayed children, one level further where the first is a single wrapper
            kids0 = [c for c in (getattr(content, 'children', None) or []) if getattr(c, 'display', True)]
            if len(kids0) == 1:
                kids0 = [c for c in (getattr(kids0[0], 'children', None) or []) if getattr(c, 'display', True)]
            for c in kids0:
                if not getattr(c, 'display', True):
                    continue
                kids = [[type(k).__name__, str(getattr(k, 'name', ''))[:20], rect(k)] for k in (getattr(c, 'children', None) or [])[:8]]
                rows.append([type(c).__name__, str(getattr(c, 'name', ''))[:24], rect(c), kids])
                if len(rows) >= 4:
                    break
            out['rows'] = rows
        finally:
            if panel is not None and isinstance(inner, int):
                safe(lambda: panel._tabs.SelectByIdx(inner))
    finally:
        if saved and not str(saved).startswith('error'):
            safe(lambda: wnd._tabs.SelectByID(saved))
    return dict(station=session.stationid, rect=[wl, wt, ww, wh], saved=str(saved), out=out)

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
