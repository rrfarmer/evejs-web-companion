"""The Route info panel's body with two waypoints: the container rebuilt for the current view (as
infoPanelSvc.OnViewStateChanged does), the Route panel read (its texts by class and name, its markers by class, the
autopilot route), then starMapSvc.SetWaypoint(30000144, clearOtherWaypoints=True) - Perimeter, one jump from Jita -
then SetWaypoint(30000145) - New Caldari, added after it - and the panel read again with its settings menu's buttons
(the header UtilMenu expanded, its UtilMenuButton texts, closed), then ClearWaypoints() and the panel read once more."""
import blue

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def text(v):
    if v is None:
        return None
    return unicode(v)[:700].encode('utf-8')

def walk(o, texts, kinds, depth=0):
    if depth > 14:
        return
    name = type(o).__name__
    kinds[name] = kinds.get(name, 0) + 1
    t = getattr(o, 'text', None)
    if isinstance(t, basestring) and t and safe(lambda: bool(o.display)) is True:
        texts.append([name, safe(lambda: str(o.name)), text(t), safe(lambda: [round(x, 3) for x in o.GetRGBA()]) if hasattr(o, 'GetRGBA') else None])
    for c in (getattr(o, 'children', None) or []):
        walk(c, texts, kinds, depth + 1)

def read(panel):
    texts, kinds = [], {}
    walk(panel, texts, kinds)
    markers = dict((k, v) for k, v in kinds.items() if 'Marker' in k or 'Waypoint' in k or 'Jump' in k or 'Icon' in k)
    icons = []
    def sprites(o, depth=0):
        if depth > 16:
            return
        if type(o).__name__ == 'AutopilotDestinationIcon':
            found = []
            def inner(x, d=0):
                if d > 4:
                    return
                tp = getattr(x, 'texturePath', None)
                if tp:
                    found.append([type(x).__name__, str(tp), safe(lambda: [round(v, 3) for v in x.GetRGBA()]), safe(lambda: bool(x.display))])
                for cc in (getattr(x, 'children', None) or []):
                    inner(cc, d + 1)
            inner(o)
            icons.append(dict(hint=safe(lambda: text(o.hint)), size=safe(lambda: [o.width, o.height]), sprites=found))
        for cc in (getattr(o, 'children', None) or []):
            sprites(cc, depth + 1)
    sprites(panel)
    return dict(mode=safe(lambda: int(panel.mode)), routeData=safe(lambda: list(panel.routeData or [])),
                route=safe(lambda: list(sm.GetService('starmap').GetAutopilotRoute() or [])), texts=texts, markers=markers, icons=icons)

def menu_buttons(p):
    hb = p.headerButton
    hb.ExpandMenu()
    blue.synchro.SleepWallclock(1500)
    menu = hb._menu() if hb._menu else None
    found = []
    def walk2(o, depth=0):
        if depth > 10:
            return
        if type(o).__name__ == 'UtilMenuButton':
            t = []
            def lab(x, d=0):
                if d > 4:
                    return
                v = getattr(x, 'text', None)
                if isinstance(v, basestring) and v:
                    t.append(text(v))
                for cc in (getattr(x, 'children', None) or []):
                    lab(cc, d + 1)
            lab(o)
            found.append(t[:1])
        for cc in (getattr(o, 'children', None) or []):
            walk2(cc, depth + 1)
    if menu is not None:
        walk2(menu)
        menu.Close()
    return found

def measure():
    from eve.client.script.ui.shared.infoPanels.infoPanelRoute import InfoPanelRoute
    svc = sm.GetService('infoPanel')
    svc.ReconstructAllPanels(settingsID=sm.GetService('viewState').GetCurrentView().name)
    blue.synchro.SleepWallclock(2500)
    c = svc.infoPanelContainer
    panel = lambda: c.GetPanelByTypeID(InfoPanelRoute.panelTypeID)
    if panel() is None:
        return {'fixtureError': 'no route panel'}
    star = sm.GetService('starmap')
    out = dict(system=session.solarsystemid2, station=session.stationid, waypointsBefore=safe(lambda: list(star.GetWaypoints())))
    out['before'] = read(panel())
    try:
        star.SetWaypoint(30000144, clearOtherWaypoints=True)
        blue.synchro.SleepWallclock(4000)
        out['waypoints'] = safe(lambda: list(star.GetWaypoints()))
        star.SetWaypoint(30000145)
        blue.synchro.SleepWallclock(4000)
        out['waypoints2'] = safe(lambda: list(star.GetWaypoints()))
        out['withTwo'] = read(panel())
        out['menuButtons'] = safe(lambda: menu_buttons(panel()))
    finally:
        star.ClearWaypoints()
        blue.synchro.SleepWallclock(2500)
        out['waypointsAfter'] = safe(lambda: list(star.GetWaypoints()))
        out['cleared'] = read(panel())
    return out

result = safe(measure)
