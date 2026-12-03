"""The docked Station Services window's Guests tab rows (userentry User entries): the guestsPanel tab selected (the saved
stationsLobbyTabs tab read first and selected again at the end), then the first guest entry's subtree with its background lists
(class, name, place relative to the window, text, texture, colour, opacity) read idle, 0.5 s after OnMouseEnter and after
OnMouseExit, and its GetMenu() entries (label path, text, group, a function or a submenu one level down) read without opening a
menu. Nothing is clicked or chosen; no chat or mail."""
import blue

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def label_of(x):
    if x is None:
        return None
    try:
        import localization
        if isinstance(x, (tuple, list)) and x and isinstance(x[0], basestring) and x[0].startswith('UI/'):
            return [x[0], unicode(localization.GetByLabel(*x) if len(x) == 1 else localization.GetByLabel(x[0], **(x[1] if len(x) > 1 and isinstance(x[1], dict) else {}))).encode('utf-8')]
    except Exception:
        pass
    path = getattr(x, 'labelPath', None) or getattr(x, 'path', None)
    text = safe(lambda: unicode(x).encode('utf-8'))
    return [path, str(text)[:60]] if path else str(text)[:60]

def entry_data(e, depth):
    row = {'cls': type(e).__name__, 'path': safe(lambda: e.GetLabelPath()), 'text': str(safe(lambda: unicode(e.GetText()).encode('utf-8')))[:60]}
    row['group'] = str(getattr(e, 'menuGroupID', None))
    row['enabled'] = safe(lambda: e.IsEnabled())
    if safe(lambda: e.HasSubMenuData()) is True:
        raw = getattr(e, '_subMenuData', None)
        if callable(raw):
            row['sub'] = '(built on open)'
        elif depth < 1:
            row['sub'] = entries(safe(lambda: e.GetSubMenuData()), depth + 1)
    elif safe(lambda: e.HasFunction()) is True:
        row['func'] = True
    return row

def entries(menu, depth=0):
    out = []
    if hasattr(menu, 'GetEntries'):
        return [entry_data(e, depth) if e is not None else None for e in menu.GetEntries()]
    for e in (menu or []):
        if e is None:
            out.append(None)
            continue
        if not isinstance(e, (tuple, list)):
            cls = type(e).__name__
            text = getattr(e, 'text', None) or getattr(e, 'label', None)
            sub = getattr(e, 'subMenuData', None) or getattr(e, 'subMenu', None)
            row = {'cls': cls, 'label': label_of(text)}
            if callable(sub) and depth < 1:
                sub = safe(sub)
            if isinstance(sub, (list, tuple)) and depth < 1:
                row['sub'] = entries(sub, depth + 1)
            out.append(row)
            continue
        lab = label_of(e[0]) if len(e) else None
        rest = e[1] if len(e) > 1 else None
        row = {'label': lab}
        if isinstance(rest, (list, tuple)):
            row['sub'] = entries(rest, depth + 1) if depth < 1 else len(rest)
        elif callable(rest):
            row['func'] = getattr(rest, '__name__', type(rest).__name__)[:30]
        out.append(row)
    return out

def measure():
    from eve.client.script.ui.shared.dockedUI.lobbyWnd import LobbyWnd
    from eve.client.script.ui.shared.dockedUI.inventory import InventoryPanel
    from eve.client.script.ui.shared.itemShip import ShipItemCard
    wnd = None
    for _ in xrange(30):
        wnd = LobbyWnd.GetIfOpen()
        if wnd is not None and not wnd.destroyed:
            break
        blue.synchro.SleepWallclock(500)
    if wnd is None:
        return {'fixtureError': 'no lobby window'}
    def find_all(o, test, out, depth=0, limit=22):
        if depth > limit:
            return
        if test(o):
            out.append(o)
            return
        for c in (getattr(o, 'children', None) or []):
            find_all(c, test, out, depth + 1, limit)
    from eve.client.script.ui.shared.userentry import User
    wl, wt, ww, wh = wnd.GetAbsolute()
    def read(o):
        rows = []
        def walk(x, d=0, bg=False):
            if d > 8 or len(rows) >= 40:
                return
            if not bg and not getattr(x, 'display', True):
                return
            r = safe(lambda: x.GetAbsolute())
            rel = [r[0] - wl, r[1] - wt, r[2], r[3]] if isinstance(r, tuple) else r
            row = [d, ('bg:' if bg else '') + type(x).__name__, str(getattr(x, 'name', ''))[:22], rel]
            t = getattr(x, 'text', None)
            if isinstance(t, basestring) and t.strip():
                row.append('t:' + t[:30].encode('utf-8'))
            if hasattr(x, 'texturePath'):
                row.append('x:' + str(safe(lambda: x.texturePath))[-44:])
            if hasattr(x, 'GetRGBA'):
                row.append('c:' + str(safe(lambda: [round(v, 3) for v in x.GetRGBA()])))
            row.append('o:' + str(safe(lambda: round(x.opacity, 3))))
            rows.append(row)
            for bgc in (getattr(x, 'background', None) or []):
                walk(bgc, d + 1, True)
            for c in (getattr(x, 'children', None) or []):
                walk(c, d + 1)
        walk(o)
        return rows
    saved = safe(lambda: settings.user.ui.Get('stationsLobbyTabs', None))
    out = {}
    try:
        wnd._tabs.SelectByID('guestsPanel')
        blue.synchro.SleepWallclock(2500)
        users = []
        find_all(wnd, lambda o: isinstance(o, User) and getattr(o, 'display', True), users)
        out['count'] = len(users)
        if users:
            u = users[0]
            out['cls'] = type(u).__name__
            out['idle'] = read(u)
            u.OnMouseEnter()
            blue.synchro.SleepWallclock(500)
            out['hover'] = read(u)
            u.OnMouseExit()
            blue.synchro.SleepWallclock(500)
            menu = safe(lambda: u.GetMenu())
            out['menu'] = entries(menu) if (isinstance(menu, (list, tuple)) or hasattr(menu, 'GetEntries')) else str(menu)[:200]
            if len(users) > 1:
                out['second'] = read(users[1])[:3]
    finally:
        if saved and not str(saved).startswith('error'):
            safe(lambda: wnd._tabs.SelectByID(saved))
    return dict(station=session.stationid, saved=str(saved), result=out)

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
