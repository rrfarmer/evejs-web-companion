"""The docked Station Services window's Hangars Items view in Icons: the InventoryPanel's Items tab (SelectByIdx(1); the read index
selected again), the StationItems container's viewMode read and set to Icons (set back after); then the container's place and
its scroll's, and the first 10 InvItems' places relative to the window (with each item's icon and name label places). The
saved stationsLobbyTabs tab is selected again at the end. Nothing is clicked."""
import blue

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def measure():
    from eve.client.script.ui.shared.dockedUI.lobbyWnd import LobbyWnd
    from eve.client.script.ui.shared.dockedUI.inventory import InventoryPanel
    from eve.client.script.ui.shared.item import InvItem
    from inventorycommon.const import VIEWMODE_DETAILS, VIEWMODE_LIST, VIEWMODE_ICONS
    wnd = None
    for _ in xrange(30):
        wnd = LobbyWnd.GetIfOpen()
        if wnd is not None and not wnd.destroyed:
            break
        blue.synchro.SleepWallclock(500)
    if wnd is None:
        return {'fixtureError': 'no lobby window'}
    wl, wt, ww, wh = wnd.GetAbsolute()
    def find(o, test, depth=0, limit=22):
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
            if d > 10 or len(rows) >= 40:
                return
            r = safe(lambda: x.GetAbsolute())
            rel = [r[0] - wl, r[1] - wt, r[2], r[3]] if isinstance(r, tuple) else r
            row = [d, ('bg:' if bg else '') + type(x).__name__, str(getattr(x, 'name', ''))[:24], rel, getattr(x, 'display', None)]
            if hasattr(x, 'texturePath'):
                row.append('x:' + str(safe(lambda: x.texturePath))[-48:])
            if hasattr(x, 'GetRGBA'):
                row.append('c:' + str(safe(lambda: [round(v, 3) for v in x.GetRGBA()])))
            row.append('o:' + str(safe(lambda: round(x.opacity, 3))))
            pad = getattr(x, 'padding', None)
            if pad and pad != (0, 0, 0, 0):
                row.append('p:' + str(pad))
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
        out['inner'] = inner
        try:
            if panel is not None:
                panel._tabs.SelectByIdx(1)
                blue.synchro.SleepWallclock(2000)
            cont = find(wnd, lambda o: type(o).__name__ == 'StationItems', limit=16)
            if cont is not None:
                before = cont.viewMode
                out['before'] = str(before)
                try:
                    for mode in (VIEWMODE_ICONS,):
                        cont.SetInvContViewMode(mode)
                        blue.synchro.SleepWallclock(1500)
                        item = find(cont, lambda o: isinstance(o, InvItem))
                        if item is None:
                            out[str(mode)] = 'no item'
                            continue
                        items = []
                        def all_items(o, depth=0):
                            if depth > 22 or len(items) >= 10:
                                return
                            if isinstance(o, InvItem):
                                items.append(o)
                                return
                            for c in (getattr(o, 'children', None) or []):
                                all_items(c, depth + 1)
                        all_items(cont)
                        def rect(x):
                            r = safe(lambda: x.GetAbsolute())
                            return [r[0] - wl, r[1] - wt, r[2], r[3]] if isinstance(r, tuple) else r
                        def part(x, name):
                            got = find(x, lambda o: getattr(o, 'name', '') == name, limit=8)
                            return rect(got) if got is not None else None
                        out[str(mode)] = {'cont': rect(cont), 'scroll': rect(safe(lambda: cont.scroll)) if hasattr(cont, 'scroll') else None,
                                          'items': [[rect(i), part(i, 'icon'), part(i, 'name') or part(i, 'label'), str(getattr(i, 'name', ''))[:24]] for i in items]}
                finally:
                    cont.SetInvContViewMode(before)
                    blue.synchro.SleepWallclock(500)
                    out['after'] = str(cont.viewMode)
        finally:
            if panel is not None and isinstance(inner, int):
                safe(lambda: panel._tabs.SelectByIdx(inner))
    finally:
        if saved and not str(saved).startswith('error'):
            safe(lambda: wnd._tabs.SelectByID(saved))
    return dict(station=session.stationid, rect=[wl, wt, ww, wh], saved=str(saved), modes=out)

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
