"""The docked Inventory window's (invWindow.InventoryPrimary) item menus: the window opened if it was not (closed again after),
the Item hangar shown (ShowInvContainer on StationItems, branchHistory off), the first two InvItems' GetMenu built as the client
builds a shown menu (CreateMenuDataFromRawTuples: each entry's label path, text, group), then the same for the Ship hangar
(StationShips); the container shown before is shown again. No menu is opened and no entry is chosen."""
import blue
from carbonui.uicore import uicore
from eve.client.script.ui.shared.inventory.invWindow import InventoryPrimary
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
    from eve.client.script.ui.shared.item import InvItem
    from carbonui.control.contextMenu.menuDataFactory import CreateMenuDataFromRawTuples
    opened = InventoryPrimary.GetIfOpen()
    if opened is None:
        uicore.cmd.OpenInventory()
        blue.synchro.SleepWallclock(2500)
    wnd = InventoryPrimary.GetIfOpen()
    if wnd is None:
        return {'fixtureError': 'no inventory window'}
    before = getattr(wnd, 'currInvID', None)
    out = {}
    def find_all(o, test, found, depth=0, limit=24):
        if depth > limit or len(found) >= 2:
            return
        if test(o):
            found.append(o)
            return
        for c in (getattr(o, 'children', None) or []):
            find_all(c, test, found, depth + 1, limit)
    try:
        for key, invID in (('items', ('StationItems', session.stationid)), ('ships', ('StationShips', session.stationid))):
            safe(lambda: wnd.ShowInvContainer(invID, branchHistory=False))
            blue.synchro.SleepWallclock(2500)
            found = []
            find_all(wnd.invCont, lambda o: isinstance(o, InvItem) and getattr(o, 'display', True), found)
            got = []
            for it in found:
                raw = safe(lambda: it.GetMenu())
                menu = safe(lambda: CreateMenuDataFromRawTuples(raw)) if not hasattr(raw, 'GetEntries') else raw
                got.append({'name': str(getattr(it, 'name', ''))[:30], 'typeID': safe(lambda: it.rec.typeID), 'menu': entries(menu) if hasattr(menu, 'GetEntries') else str(menu)[:200]})
            out[key] = got
    finally:
        if before is not None:
            safe(lambda: wnd.ShowInvContainer(before, branchHistory=False))
            blue.synchro.SleepWallclock(500)
        if opened is None:
            safe(lambda: wnd.Close())
    return dict(station=session.stationid, out=out)

result = safe(measure)
import json
result = safe(lambda: json.loads(json.dumps(result, default=lambda o: str(o)[:120])))
