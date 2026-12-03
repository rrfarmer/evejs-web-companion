"""The docked Station Services window's Hangars Items view items' context menus (item.py InvItem.GetMenu): the Hangars tab
selected (the saved stationsLobbyTabs tab selected again at the end), the InventoryPanel's Items tab (SelectByIdx(1); the read index
selected again), then for the first two items the entries GetMenu() returns as the menu is built - CreateMenuDataFromRawTuples, which
sorts them by menuUtil.menuHierarchy and puts a separator at each group change - each entry's label path, text, group, a function or
a submenu one level down. No menu is opened and no entry is chosen."""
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
                panel._tabs.SelectByIdx(1)
                blue.synchro.SleepWallclock(1500)
            cards = []
            from eve.client.script.ui.shared.item import InvItem
            find_all(wnd, lambda o: isinstance(o, InvItem) and getattr(o, 'display', True), cards)
            out['cards'] = []
            for card in cards[:2]:
                from carbonui.control.contextMenu.menuDataFactory import CreateMenuDataFromRawTuples
                raw = safe(lambda: card.GetMenu())
                menu = safe(lambda: CreateMenuDataFromRawTuples(raw)) if not hasattr(raw, 'GetEntries') else raw
                out['cards'].append({'name': str(getattr(card, 'name', '')), 'typeID': getattr(card, 'typeID', None), 'label': str(getattr(getattr(card, 'sr', None), 'label', None) and card.sr.label.text)[:40], 'menu': entries(menu) if (isinstance(menu, (list, tuple)) or hasattr(menu, 'GetEntries')) else str(menu)[:200]})
        finally:
            if panel is not None and isinstance(inner, int):
                safe(lambda: panel._tabs.SelectByIdx(inner))
    finally:
        if saved and not str(saved).startswith('error'):
            safe(lambda: wnd._tabs.SelectByID(saved))
    return dict(station=session.stationid, saved=str(saved), result=out)

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
