"""The docked Inventory window (invWindow.InventoryPrimary) as the client draws it at its saved place: opened with
uicore.cmd.OpenInventory if it was not open (and closed again at the end), then every displayed child with a size (with
its background lists) walked - depth, class, name, place relative to the window, text, texture, colour, font size - to
depth 16, the first 220. Nothing is moved, nothing selected."""
import blue
from carbonui.uicore import uicore
from eve.client.script.ui.shared.inventory.invWindow import InventoryPrimary

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def text(v):
    try:
        return unicode(v)[:60].encode('utf-8')
    except Exception:
        return str(v)[:60]

def measure():
    opened = InventoryPrimary.GetIfOpen()
    if opened is None:
        uicore.cmd.OpenInventory()
        blue.synchro.SleepWallclock(2500)
    wnd = InventoryPrimary.GetIfOpen()
    if wnd is None:
        return {'fixtureError': 'no inventory window'}
    try:
        blue.synchro.SleepWallclock(1500)
        wl, wt, ww, wh = wnd.GetAbsolute()
        rows = []
        def walk(o, d=0, bg=False):
            if d > 16 or len(rows) >= 220:
                return
            if not bg and not getattr(o, 'display', True):
                return
            r = safe(lambda: o.GetAbsolute())
            rel = [r[0] - wl, r[1] - wt, r[2], r[3]] if isinstance(r, tuple) else r
            row = [d, ('bg:' if bg else '') + type(o).__name__, text(getattr(o, 'name', ''))[:26], rel]
            t = getattr(o, 'text', None)
            if isinstance(t, basestring) and t.strip():
                row.append('t:' + text(t)[:44])
            if hasattr(o, 'texturePath'):
                tex = safe(lambda: o.texturePath)
                if tex and not str(tex).startswith('error'):
                    row.append('x:' + text(tex)[-46:])
            if hasattr(o, 'GetRGBA'):
                row.append('c:' + str(safe(lambda: [round(v, 3) for v in o.GetRGBA()])))
            fs = getattr(o, 'fontsize', None)
            if fs:
                row.append('f:' + str(fs))
            if isinstance(rel, list) and rel[2] > 0 and rel[3] > 0:
                rows.append(row)
            for b in (getattr(o, 'background', None) or []):
                walk(b, d + 1, True)
            for c in (getattr(o, 'children', None) or []):
                walk(c, d + 1)
        walk(wnd)
        return dict(station=session.stationid, rect=[wl, wt, ww, wh], wasOpen=opened is not None, rows=rows)
    finally:
        if opened is None:
            safe(lambda: wnd.Close())

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
