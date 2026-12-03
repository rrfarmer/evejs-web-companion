"""The docked Station Services window (dockedUI/lobbyWnd.LobbyWnd) as the client draws it: its rect, and in drawing order
every displayed child with a size (depth, class, name, place relative to the window, and its text, texture or hint
where it has one), to depth 16, the first 220. Read only: the window is the one the station already shows."""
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
        if d > 16 or len(rows) >= 220:
            return
        if not getattr(o, 'display', True):
            return
        n = type(o).__name__
        r = safe(lambda: o.GetAbsolute())
        rel = [r[0] - wl, r[1] - wt, r[2], r[3]] if isinstance(r, tuple) else r
        t = getattr(o, 'text', None)
        tex = safe(lambda: o.texturePath) if hasattr(o, 'texturePath') else None
        hint = safe(lambda: o.hint) if hasattr(o, 'hint') else None
        row = [d, n, text(getattr(o, 'name', ''))[:30], rel]
        if isinstance(t, basestring) and t.strip():
            row.append('t:' + text(t)[:50])
        if tex and not str(tex).startswith('error'):
            row.append('x:' + text(tex)[-50:])
        if hint and not str(hint).startswith('error'):
            row.append('h:' + text(hint)[:40])
        if isinstance(rel, list) and rel[2] > 0 and rel[3] > 0:
            rows.append(row)
        for c in (getattr(o, 'children', None) or []):
            walk(c, d + 1)
    walk(wnd)
    return dict(station=session.stationid, rect=[wl, wt, ww, wh], desktop=[uicore.desktop.width, uicore.desktop.height], compact=safe(lambda: wnd.IsCompact()) if hasattr(wnd, 'IsCompact') else None, rows=rows)

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
