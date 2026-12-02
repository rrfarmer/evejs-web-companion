"""The Route info panel's settings menu (InfoPanelRoute.GetSettingsMenu through its header UtilMenu): the container
rebuilt for the current view (as infoPanelSvc.OnViewStateChanged does), the Route panel's headerButton expanded
(UtilMenu.ExpandMenu), each entry of the open menu read in order (class, text, checked, state; the slider's value and
label; the edit's hint), then the menu closed. Nothing is clicked."""
import blue

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def text(v):
    if v is None:
        return None
    return unicode(v)[:120].encode('utf-8')

def label_of(o, depth=0):
    if depth > 4:
        return None
    t = getattr(o, 'text', None)
    if isinstance(t, basestring) and t:
        return text(t)
    for c in (getattr(o, 'children', None) or []):
        found = label_of(c, depth + 1)
        if found:
            return found
    return None

def describe(o):
    name = type(o).__name__
    d = dict(cls=name, name=safe(lambda: str(o.name)))
    for attr in ('checked', '_checked'):
        if hasattr(o, attr):
            d['checked'] = safe(lambda: bool(getattr(o, attr)))
            break
    if hasattr(o, 'GetValue') and 'checked' not in d:
        d['value'] = safe(lambda: text(o.GetValue()))
    if hasattr(o, 'hintText'):
        d['hintText'] = safe(lambda: text(o.hintText))
    d['state'] = safe(lambda: int(o.state))
    d['text'] = safe(lambda: label_of(o))
    return d

def walk(o, out, depth=0):
    if depth > 10:
        return
    name = type(o).__name__
    if name in ('UtilMenuCheckBox', 'UtilMenuRadioBox', 'UtilMenuIconText', 'UtilMenuButton', 'UtilMenuDivider', 'UtilMenuSpace',
                'Slider', 'SingleLineEditText', 'Button', 'Line', 'Divider') or 'UtilMenu' in name and name not in ('UtilMenu', 'ExpandedUtilMenu'):
        out.append(describe(o))
        if name in ('Slider', 'SingleLineEditText'):
            return
    for c in (getattr(o, 'children', None) or []):
        walk(c, out, depth + 1)

def measure():
    from eve.client.script.ui.shared.infoPanels.infoPanelRoute import InfoPanelRoute
    svc = sm.GetService('infoPanel')
    svc.ReconstructAllPanels(settingsID=sm.GetService('viewState').GetCurrentView().name)
    blue.synchro.SleepWallclock(2500)
    c = svc.infoPanelContainer
    panel = c.GetPanelByTypeID(InfoPanelRoute.panelTypeID)
    if panel is None:
        return {'fixtureError': 'no route panel', 'settingsID': str(c.settingsID)}
    hb = panel.headerButton
    out = dict(settingsID=str(c.settingsID), docked=bool(session.stationid or session.structureid),
               autopilot=safe(lambda: bool(sm.GetService('autoPilot').GetState())),
               routeType=safe(lambda: str(sm.GetService('clientPathfinderService').GetAutopilotRouteType())),
               waypoints=safe(lambda: list(sm.GetService('starmap').GetWaypoints())),
               settings=dict(pfPenalty=safe(lambda: settings.char.ui.Get('pfPenalty', 50.0)),
                             includeJumpGates=safe(lambda: settings.char.ui.Get('pathFinder_includeJumpGates', 0)),
                             pfAvoidPodKill=safe(lambda: settings.char.ui.Get('pfAvoidPodKill', 0)),
                             pfAvoidSystems=safe(lambda: settings.char.ui.Get('pfAvoidSystems', 1)),
                             stopAtEachWaypoint=safe(lambda: settings.user.ui.Get('autopilot_stop_at_each_waypoint', 0)),
                             routeVisualizationEnabled=safe(lambda: settings.user.ui.Get('routeVisualizationEnabled', True))))
    hb.ExpandMenu()
    blue.synchro.SleepWallclock(1500)
    menu = safe(lambda: hb._menu() if hb._menu else None)
    entries = []
    if menu is not None and not isinstance(menu, basestring):
        out['menuClass'] = type(menu).__name__
        walk(menu, entries)
    out['entries'] = entries
    safe(lambda: menu.Close())
    blue.synchro.SleepWallclock(500)
    out['closed'] = safe(lambda: not hb.IsExpanded())
    return out

result = safe(measure)
