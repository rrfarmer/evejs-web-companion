"""The docked Station Services window's Hangars Ships view in Icons, Details and List (the StationShips container's viewMode read
first, SetInvContViewMode(icons), read, (details), read, (list), read, then the read viewMode set again - it is kept in the
container's view_mode_setting), the Hangars panel with its Items tab (the InventoryPanel's TabGroup, settingsID lobbyInventoryPanel:
its selected index read first, SelectByIdx(0), and the saved index selected again at the end) (dockedUI/lobbyWnd.LobbyWnd, the inventory panel) as the client draws it: the
Hangars tab selected (_tabs.SelectByID - it saves settings.user.ui stationsLobbyTabs: the saved tab is read first and selected
again at the end), then every displayed child with a size under the tabs (with its colour and opacity where it has them) (y past 414; depth, class, name, place relative to
the window, text, texture or hint), to depth 18, the first 160. Nothing else is changed."""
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
        if d > 22 or len(rows) >= 90:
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
        rgba = safe(lambda: [round(x, 3) for x in o.GetRGBA()]) if hasattr(o, 'GetRGBA') else None
        if isinstance(rgba, list):
            row.append('c:' + str(rgba) + ' o:' + str(safe(lambda: round(o.opacity, 3))))
        if isinstance(rel, list) and rel[2] > 0 and rel[3] > 0 and 478 <= rel[1] < 640:
            rows.append(row)
        for c in (getattr(o, 'children', None) or []):
            walk(c, d + 1)
    saved = safe(lambda: settings.user.ui.Get('stationsLobbyTabs', None))
    try:
        wnd._tabs.SelectByID('inventoryPanel')
        blue.synchro.SleepWallclock(2000)
        from eve.client.script.ui.shared.dockedUI.inventory import InventoryPanel
        found = []
        def find(o, depth=0):
            if depth > 12 or found:
                return
            if isinstance(o, InventoryPanel):
                found.append(o)
                return
            for c in (getattr(o, 'children', None) or []):
                find(c, depth + 1)
        find(wnd)
        panel = found[0] if found else None
        inner = safe(lambda: panel._tabs.GetSelectedIdx()) if panel is not None else None
        try:
            if panel is not None:
                panel._tabs.SelectByIdx(0)
                blue.synchro.SleepWallclock(2000)
            viewMode = safe(lambda: str(getattr(panel._items_panel, '_inventory_container', None) and panel._items_panel._inventory_container.viewMode))
            from inventorycommon.const import VIEWMODE_DETAILS, VIEWMODE_LIST, VIEWMODE_ICONS
            conts = []
            def findc(o, depth=0):
                if depth > 16 or conts:
                    return
                if type(o).__name__ == 'StationShips':
                    conts.append(o)
                    return
                for c in (getattr(o, 'children', None) or []):
                    findc(c, depth + 1)
            findc(wnd)
            cont = conts[0] if conts else None
            views = {}
            if cont is not None:
                before = cont.viewMode
                views['before'] = str(before)
                try:
                    for mode in (VIEWMODE_ICONS, VIEWMODE_DETAILS, VIEWMODE_LIST):
                        cont.SetInvContViewMode(mode)
                        blue.synchro.SleepWallclock(1500)
                        del rows[:]
                        walk(cont)
                        views[str(mode)] = list(rows)
                finally:
                    cont.SetInvContViewMode(before)
                    blue.synchro.SleepWallclock(500)
                    views['after'] = str(cont.viewMode)
        finally:
            if panel is not None and isinstance(inner, int):
                safe(lambda: panel._tabs.SelectByIdx(inner))
    finally:
        if saved and not str(saved).startswith('error'):
            safe(lambda: wnd._tabs.SelectByID(saved))
    return dict(station=session.stationid, rect=[wl, wt, ww, wh], desktop=[uicore.desktop.width, uicore.desktop.height], compact=safe(lambda: wnd.IsCompact()) if hasattr(wnd, 'IsCompact') else None, views=views, saved=text(saved), innerSaved=inner)

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
