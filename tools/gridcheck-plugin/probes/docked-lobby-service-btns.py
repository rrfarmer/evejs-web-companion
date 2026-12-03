"""The docked Station Services window's service buttons (dockedUI/serviceBtn.StationServiceBtn, a ButtonIcon each) idle and
hovered: every service button's subtree with its background lists (class, name, place relative to the window, texture, colour,
opacity) read idle - the first eight - then the first button read 0.5 s after OnMouseEnter and 0.5 s after OnMouseExit. Only the
button's mouse handlers run; nothing is clicked and no tab is changed."""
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
    from eve.client.script.ui.shared.dockedUI.serviceBtn import StationServiceBtn
    btns = []
    find_all(wnd, lambda o: isinstance(o, StationServiceBtn), btns, limit=16)
    out = {'count': len(btns), 'idle': [read(b) for b in btns[:8]]}
    out['iconSize'] = getattr(btns[0], 'iconSize', None) if btns else None
    out['hoverBG'] = getattr(btns[0], 'isHoverBGUsed', None) if btns else None
    if btns:
        btns[0].OnMouseEnter()
        blue.synchro.SleepWallclock(500)
        out['hover'] = read(btns[0])
        btns[0].OnMouseExit()
        blue.synchro.SleepWallclock(500)
        out['exit'] = read(btns[0])
    saved = None
    return dict(station=session.stationid, rect=[wl, wt, ww, wh], saved=str(saved), tabs=out)

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
