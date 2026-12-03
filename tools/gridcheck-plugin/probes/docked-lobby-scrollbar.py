"""The docked Station Services window's Hangars Ships list scrollbar (the native pilot's ship hangar scrolls): the Hangars tab
selected (the saved stationsLobbyTabs tab selected again after), the InventoryPanel's Ships tab (the read index selected again),
the Details view (the container's view mode set back after); then the first displayed Scrollbar under the panel walked with its
background lists (class, name, place relative to the window, texture, colour, opacity, display) idle, 0.5 s after its handle's
OnMouseEnter and 0.5 s after OnMouseExit. Nothing is scrolled or clicked."""
import blue

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def measure():
    from eve.client.script.ui.shared.dockedUI.lobbyWnd import LobbyWnd
    from eve.client.script.ui.shared.dockedUI.inventory import InventoryPanel
    from inventorycommon.const import VIEWMODE_DETAILS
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
    def read(o):
        rows = []
        def walk(x, d=0, bg=False):
            if d > 8 or len(rows) >= 30:
                return
            r = safe(lambda: x.GetAbsolute())
            rel = [r[0] - wl, r[1] - wt, r[2], r[3]] if isinstance(r, tuple) else r
            row = [d, ('bg:' if bg else '') + type(x).__name__, str(getattr(x, 'name', ''))[:24], rel, getattr(x, 'display', None)]
            if hasattr(x, 'texturePath'):
                row.append('x:' + str(safe(lambda: x.texturePath))[-50:])
            if hasattr(x, 'GetRGBA'):
                row.append('c:' + str(safe(lambda: [round(v, 3) for v in x.GetRGBA()])))
            row.append('o:' + str(safe(lambda: round(x.opacity, 3))))
            rows.append(row)
            for b in (getattr(x, 'background', None) or []):
                walk(b, d + 1, True)
            for c in (getattr(x, 'children', None) or []):
                walk(c, d + 1)
        walk(o)
        return rows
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
            before = getattr(cont, 'viewMode', None) if cont is not None else None
            out['before'] = str(before)
            try:
                if cont is not None:
                    cont.SetInvContViewMode(VIEWMODE_DETAILS)
                    blue.synchro.SleepWallclock(2000)
                bar = find(panel or wnd, lambda o: type(o).__name__ == 'Scrollbar' and getattr(o, 'display', True), limit=22)
                if bar is None:
                    out['bar'] = 'no scrollbar'
                else:
                    out['idle'] = read(bar)
                    handle = find(bar, lambda o: type(o).__name__ == 'ScrollHandle', limit=6)
                    if handle is not None:
                        safe(lambda: handle.OnMouseEnter())
                        blue.synchro.SleepWallclock(500)
                        out['hover'] = read(bar)
                        safe(lambda: handle.OnMouseExit())
                        blue.synchro.SleepWallclock(500)
                        out['exit'] = read(bar)
            finally:
                if cont is not None and before is not None:
                    safe(lambda: cont.SetInvContViewMode(before))
                    blue.synchro.SleepWallclock(500)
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
