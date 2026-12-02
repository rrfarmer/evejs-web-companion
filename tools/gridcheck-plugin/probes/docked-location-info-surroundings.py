"""The location info panel's ListSurroundingsBtn (its header button, groupByType, useDynamicMapItems): its GetMenu()
entries and their submenus' first texts, docked, and the first thing's own submenu under Stations and Structures
(deeper: each entry's text, type and whether it has a submenu); nothing is chosen."""
import blue

def wait_for(predicate, tries=100, ms=100):
    for _ in xrange(tries):
        try:
            if predicate():
                return True
        except Exception:
            pass
        blue.synchro.SleepWallclock(ms)
    return False

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def entry_text(e):
    for k in ('text', 'label', 'caption'):
        v = getattr(e, k, None)
        if v is not None:
            return str(getattr(v, 'GetText', lambda: v)() if hasattr(v, 'GetText') else v)[:80]
    if isinstance(e, (list, tuple)) and e:
        return str(e[0])[:80]
    return str(e)[:80]

def entry_sub(e):
    sub = None
    for k in ('subMenuData', '_subMenuData', 'submenu', 'subMenu'):
        sub = getattr(e, k, None)
        if sub is not None:
            break
    if sub is None and hasattr(e, 'GetSubMenuData'):
        sub = safe(e.GetSubMenuData)
    if sub is None and isinstance(e, (list, tuple)) and len(e) > 1:
        sub = e[1]
    if callable(sub):
        sub = safe(sub)
    if isinstance(sub, (list, tuple)):
        return dict(count=len(sub), first=[entry_text(x) for x in sub[:20]])
    return None

def raw_sub(e):
    sub = None
    for k in ('subMenuData', '_subMenuData', 'submenu', 'subMenu'):
        sub = getattr(e, k, None)
        if sub is not None:
            break
    if sub is None and hasattr(e, 'GetSubMenuData'):
        sub = safe(e.GetSubMenuData)
    if sub is None and isinstance(e, (list, tuple)) and len(e) > 1:
        sub = e[1]
    if callable(sub):
        sub = safe(sub)
    return sub if isinstance(sub, (list, tuple)) else None

def thing_menu(group):
    things = raw_sub(group)
    if not things:
        return None
    first = things[0]
    inner = raw_sub(first)
    if inner is None:
        return dict(thing=entry_text(first), menu=None)
    return dict(thing=entry_text(first), menu=[dict(text=safe(lambda: entry_text(x)) if x is not None else None, type=type(x).__name__, sub=raw_sub(x) is not None if x is not None else False) for x in inner[:40]])

def walk(o, out, depth=0):
    if depth > 12:
        return
    if type(o).__name__ == 'ListSurroundingsBtn':
        out.append(o)
    for c in (getattr(o, 'children', None) or []):
        walk(c, out, depth + 1)

def measure():
    from eve.client.script.ui.shared.infoPanels.infoPanelLocationInfo import InfoPanelLocationInfo
    panels = []
    def find(o, depth):
        if depth > 14 or panels:
            return
        if isinstance(o, InfoPanelLocationInfo):
            panels.append(o)
            return
        for c in (getattr(o, 'children', None) or []):
            find(c, depth + 1)
    find(uicore.desktop, 0)
    if not panels:
        return {'fixtureError': 'no location info panel'}
    btns = []
    walk(panels[0], btns)
    out = []
    for b in btns:
        menu = safe(lambda: b.GetMenu())
        entries = []
        if isinstance(menu, (list, tuple)):
            for e in menu[:30]:
                entries.append(dict(text=safe(lambda: entry_text(e)), type=type(e).__name__, sub=safe(lambda: entry_sub(e))))
        deeper = {}
        if isinstance(menu, (list, tuple)):
            for e in menu:
                t = safe(lambda: entry_text(e))
                if t in ('Stations', 'Structures'):
                    deeper[t] = safe(lambda: thing_menu(e))
        out.append(dict(hint=str(getattr(b, 'hint', ''))[:80], itemID=getattr(b.sr, 'itemID', None), entries=entries, deeper=deeper))
    return dict(system=session.solarsystemid2, station=session.stationid, buttons=out)

result = safe(measure)
