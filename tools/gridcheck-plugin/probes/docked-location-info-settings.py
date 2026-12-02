"""The location info panel's two character settings (SystemInfoShowNearest, SystemInfoShowSovereignty): the panel's
station / nearest line (nearestLocationInfo: its state and text) and its sovereignty container (sovInfoContainer: its
display and labels) read with both on, each turned off in turn, and both restored on."""
import blue

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def find_panel():
    from eve.client.script.ui.shared.infoPanels.infoPanelLocationInfo import InfoPanelLocationInfo
    found = []
    def walk(o, depth):
        if depth > 14 or found:
            return
        if isinstance(o, InfoPanelLocationInfo):
            found.append(o)
            return
        for c in (getattr(o, 'children', None) or []):
            walk(c, depth + 1)
    walk(uicore.desktop, 0)
    return found[0] if found else None

def texts(o, out, depth=0):
    if depth > 8:
        return
    t = getattr(o, 'text', None)
    if isinstance(t, basestring) and t:
        out.append(t[:120])
    for c in (getattr(o, 'children', None) or []):
        texts(c, out, depth + 1)

def read(panel):
    near = panel.nearestLocationInfo
    sov = panel.sovInfoContainer
    sovTexts = []
    texts(sov, sovTexts)
    return dict(nearestState=safe(lambda: int(near.state)), nearestText=safe(lambda: str(near.text)[:200]),
                sovDisplay=safe(lambda: bool(sov.display)), sovTexts=sovTexts[:6])

def measure():
    from eve.client.script.ui.shared.infoPanels.locationInfoConst import SYSTEM_INFO_SHOW_NEAREST_SETTING, SYSTEM_INFO_SHOW_SOVEREIGNTY
    panel = find_panel()
    if panel is None:
        return {'fixtureError': 'no location info panel'}
    out = {'system': session.solarsystemid2, 'station': session.stationid}
    SYSTEM_INFO_SHOW_NEAREST_SETTING.set(True)
    SYSTEM_INFO_SHOW_SOVEREIGNTY.set(True)
    blue.synchro.SleepWallclock(1500)
    out['bothOn'] = safe(lambda: read(panel))
    SYSTEM_INFO_SHOW_NEAREST_SETTING.set(False)
    blue.synchro.SleepWallclock(1500)
    out['nearestOff'] = safe(lambda: read(panel))
    SYSTEM_INFO_SHOW_NEAREST_SETTING.set(True)
    SYSTEM_INFO_SHOW_SOVEREIGNTY.set(False)
    blue.synchro.SleepWallclock(1500)
    out['sovereigntyOff'] = safe(lambda: read(panel))
    SYSTEM_INFO_SHOW_SOVEREIGNTY.set(True)
    blue.synchro.SleepWallclock(1000)
    out['restored'] = safe(lambda: read(panel))
    return out

result = safe(measure)
