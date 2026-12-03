"""The docked Station Services window's Hangars InvContQuickFilter (container.py: a SingleLineEditText with the Search hint and
a clear button) on the Ships tab - the Hangars tab selected (the saved stationsLobbyTabs tab selected again at the end), the
InventoryPanel's Ships tab (the read index selected again). The filter's subtree with its backgrounds read idle, then its input
set to rif (SetValue, as typing: the container's view filter only) and read with the ships' entries that stay, then cleared
(SetValue('')) and read. Nothing is clicked."""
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
    def find_all(o, test, out, depth=0, limit=20):
        if depth > limit:
            return
        if test(o):
            out.append(o)
            return
        for c in (getattr(o, 'children', None) or []):
            find_all(c, test, out, depth + 1, limit)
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
            t = getattr(x, 'text', None)
            if isinstance(t, basestring) and t.strip():
                row.append('t:' + t[:30].encode('utf-8'))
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
        panels = []
        find_all(wnd, lambda o: isinstance(o, InventoryPanel), panels, limit=12)
        panel = panels[0] if panels else None
        inner = safe(lambda: panel._tabs.GetSelectedIdx()) if panel is not None else None
        out['inner'] = inner
        try:
            if panel is not None:
                panel._tabs.SelectByIdx(0)
                blue.synchro.SleepWallclock(1500)
                filters = []
                find_all(panel, lambda o: type(o).__name__ == 'InvContQuickFilter' and getattr(o, 'display', True), filters, limit=16)
                if not filters:
                    out['filter'] = 'no filter'
                else:
                    qf = filters[0]
                    def entries():
                        got = []
                        find_all(panel, lambda o: type(o).__name__ in ('ShipItemCard', 'ShipItemIcon', 'Item', 'InvItem') and getattr(o, 'display', True), got, limit=22)
                        return [[type(e).__name__, str(getattr(e, 'name', ''))[:24]] for e in got]
                    out['idle'] = read(qf)
                    out['idleEntries'] = entries()
                    try:
                        qf.quickFilterInputBox.SetValue(u'rif')
                        blue.synchro.SleepWallclock(1500)
                        out['typed'] = read(qf)
                        out['typedEntries'] = entries()
                    finally:
                        qf.quickFilterInputBox.SetValue(u'')
                        blue.synchro.SleepWallclock(1000)
                        out['cleared'] = read(qf)
                        out['clearedEntries'] = len(entries())
        finally:
            if panel is not None and isinstance(inner, int):
                safe(lambda: panel._tabs.SelectByIdx(inner))
    finally:
        if saved and not str(saved).startswith('error'):
            safe(lambda: wnd._tabs.SelectByID(saved))
    return dict(station=session.stationid, rect=[wl, wt, ww, wh], saved=str(saved), tabs=out)

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
