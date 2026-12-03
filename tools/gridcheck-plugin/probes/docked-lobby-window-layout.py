"""The docked Station Services window (dockedUI/lobbyWnd.LobbyWnd) as the client draws it: its rect, and in drawing order
each displayed label (text, font size, colour) and each button / ButtonIcon (name, hint, enabled) with its place relative
to the window, to depth 14, the first 120. Read only: the window is the one the station already shows."""
import blue

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def text(v):
    try:
        return unicode(v)[:80].encode('utf-8')
    except Exception:
        return str(v)[:80]

def measure():
    from eve.client.script.ui.shared.dockedUI.lobbyWnd import LobbyWnd
    wnd = None
    for _ in xrange(30):
        wnd = LobbyWnd.GetIfOpen()
        if wnd is not None and not wnd.destroyed:
            break
        blue.synchro.SleepWallclock(500)
    if wnd is None:
        return {'fixtureError': 'no lobby window'}
    wl, wt, ww, wh = wnd.GetAbsolute()
    rows = []
    def walk(o, d=0):
        if d > 14 or len(rows) >= 120:
            return
        if not getattr(o, 'display', True):
            return
        n = type(o).__name__
        t = getattr(o, 'text', None)
        r = safe(lambda: o.GetAbsolute())
        rel = [r[0] - wl, r[1] - wt, r[2], r[3]] if isinstance(r, tuple) else r
        if isinstance(t, basestring) and t.strip():
            rows.append(['label', n, text(t), safe(lambda: o.fontsize), safe(lambda: [round(x, 3) for x in o.GetRGBA()]), rel])
        elif 'Button' in n:
            rows.append(['button', n, text(getattr(o, 'name', '')), text(safe(lambda: o.hint)), safe(lambda: bool(o.enabled)) if hasattr(o, 'enabled') else None, rel])
        for c in (getattr(o, 'children', None) or []):
            walk(c, d + 1)
    walk(wnd)
    return dict(station=session.stationid, rect=[wl, wt, ww, wh], desktop=[uicore.desktop.width, uicore.desktop.height], compact=safe(lambda: wnd.IsCompact()) if hasattr(wnd, 'IsCompact') else None, rows=rows)

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
