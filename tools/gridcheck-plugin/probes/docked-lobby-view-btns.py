"""The docked Station Services window's Hangars InvContViewBtns (container.py: a ButtonIcon per view mode, the current one
SetSelected) idle and hovered, on the Ships tab and on the Items tab - the Hangars tab selected (the saved stationsLobbyTabs tab
selected again at the end), the InventoryPanel's tabs (the read index selected again). For each tab every button's subtree with its
background lists (class, name, place relative to the window, texture, colour, opacity) read idle; then the first button that is not
the selected one read 0.5 s after OnMouseEnter and 0.5 s after OnMouseExit. Only the button's mouse handlers run; nothing is
clicked."""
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
            if d > 8 or len(rows) >= 30:
                return
            r = safe(lambda: x.GetAbsolute())
            rel = [r[0] - wl, r[1] - wt, r[2], r[3]] if isinstance(r, tuple) else r
            row = [d, ('bg:' if bg else '') + type(x).__name__, str(getattr(x, 'name', ''))[:24], rel, getattr(x, 'display', None)]
            if hasattr(x, 'texturePath'):
                row.append('x:' + str(safe(lambda: x.texturePath))[-48:])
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
        panels = []
        find_all(wnd, lambda o: isinstance(o, InventoryPanel), panels, limit=12)
        panel = panels[0] if panels else None
        inner = safe(lambda: panel._tabs.GetSelectedIdx()) if panel is not None else None
        out['inner'] = inner
        try:
            for idx, key in ((0, 'ships'), (1, 'items')):
                if panel is None:
                    break
                panel._tabs.SelectByIdx(idx)
                blue.synchro.SleepWallclock(1500)
                bars = []
                find_all(panel, lambda o: type(o).__name__ == 'InvContViewBtns' and getattr(o, 'display', True), bars, limit=16)
                if not bars:
                    out[key] = 'no buttons'
                    continue
                bar = bars[0]
                got = {'idle': [read(b) for b in bar.children]}
                selected = [i for i, b in enumerate(bar.children) if getattr(b, 'isSelected', False) or getattr(b, '_isSelected', False)]
                got['selected'] = selected
                target = None
                for i, b in enumerate(bar.children):
                    if i not in selected:
                        target = b
                        break
                if target is not None:
                    target.OnMouseEnter()
                    blue.synchro.SleepWallclock(500)
                    got['hover'] = read(target)
                    target.OnMouseExit()
                    blue.synchro.SleepWallclock(500)
                    got['exit'] = read(target)
                out[key] = got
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
