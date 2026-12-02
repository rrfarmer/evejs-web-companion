"""The Location and Route info panels in compact mode: the container rebuilt for the current view (as
infoPanelSvc.OnViewStateChanged does), Perimeter set as the destination (SetWaypoint(30000144, clearOtherWaypoints=True)),
then each panel switched to MODE_COMPACT (its mode property, as ToggleMode sets it), its shown texts read with its
header containers' opacities, and switched back to MODE_NORMAL; the waypoint cleared after."""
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

def shown(o):
    x = o
    while x is not None:
        if not safe(lambda: bool(x.display)) is True:
            return False
        if safe(lambda: float(x.opacity)) == 0.0:
            return False
        x = getattr(x, 'parent', None)
        if type(x).__name__ == 'InfoPanelContainer':
            return True
    return True

def walk(o, out, depth=0):
    if depth > 14:
        return
    t = getattr(o, 'text', None)
    if isinstance(t, basestring) and t and shown(o):
        out.append([type(o).__name__, safe(lambda: str(o.name)), text(t)])
    for c in (getattr(o, 'children', None) or []):
        walk(c, out, depth + 1)

def read(panel):
    texts = []
    walk(panel, texts)
    return dict(mode=safe(lambda: int(panel.mode)), texts=texts,
                headerOpacity=safe(lambda: round(float(panel.headerCont.opacity), 2)),
                compactOpacity=safe(lambda: round(float(panel.headerCompactCont.opacity), 2)),
                mainDisplay=safe(lambda: bool(panel.mainCont.display)), mainHeight=safe(lambda: panel.mainCont.GetAbsoluteSize()[1]),
                trigIcon=safe(lambda: bool(panel.headerTrigIcon.display)) if hasattr(panel, 'headerTrigIcon') else None)

def measure():
    from eve.client.script.ui.shared.infoPanels.const import infoPanelConst
    from eve.client.script.ui.shared.infoPanels.infoPanelRoute import InfoPanelRoute
    from eve.client.script.ui.shared.infoPanels.infoPanelLocationInfo import InfoPanelLocationInfo
    svc = sm.GetService('infoPanel')
    svc.ReconstructAllPanels(settingsID=sm.GetService('viewState').GetCurrentView().name)
    blue.synchro.SleepWallclock(2500)
    c = svc.infoPanelContainer
    star = sm.GetService('starmap')
    out = dict(settingsID=str(c.settingsID))
    try:
        star.SetWaypoint(30000144, clearOtherWaypoints=True)
        blue.synchro.SleepWallclock(3000)
        for name, cls in (('location', InfoPanelLocationInfo), ('route', InfoPanelRoute)):
            panel = c.GetPanelByTypeID(cls.panelTypeID)
            if panel is None:
                out[name] = 'no panel'
                continue
            out[name + 'Normal'] = read(panel)
            panel.mode = infoPanelConst.MODE_COMPACT
            blue.synchro.SleepWallclock(2000)
            panel = c.GetPanelByTypeID(cls.panelTypeID)
            out[name + 'Compact'] = read(panel)
            panel.mode = infoPanelConst.MODE_NORMAL
            blue.synchro.SleepWallclock(2000)
            out[name + 'Restored'] = safe(lambda: int(c.GetPanelByTypeID(cls.panelTypeID).mode))
    finally:
        star.ClearWaypoints()
        blue.synchro.SleepWallclock(1500)
        out['waypointsAfter'] = safe(lambda: list(star.GetWaypoints()))
    return out

result = safe(measure)
