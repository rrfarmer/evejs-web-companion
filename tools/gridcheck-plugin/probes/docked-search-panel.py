"""The Search info panel's search: the container rebuilt for the current view (as infoPanelSvc.OnViewStateChanged does),
'Perimeter' put in InfoPanelSearch's searchEdit and its Search run in its own tasklet (searchUtil.GetResultsInNewWindow
waits in ListWindow.ShowList for a choice), the window it opens read - caption, header text, its scroll's groups with
their counts and entries' labels - and closed."""
import blue
import uthread

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def text(v):
    if v is None:
        return None
    return unicode(v)[:300].encode('utf-8')

def texts_of(o, out, depth=0):
    if depth > 6:
        return
    t = getattr(o, 'text', None)
    if isinstance(t, basestring) and t:
        out.append(text(t))
    for c in (getattr(o, 'children', None) or []):
        texts_of(c, out, depth + 1)

def find_window():
    for w in uicore.registry.GetWindows():
        if safe(lambda: str(w.windowID)) == 'mySearch' or safe(lambda: str(w.name)) == 'mySearch':
            return w
    return None

def measure():
    from eve.client.script.ui.shared.infoPanels.infoPanelSearch import InfoPanelSearch
    svc = sm.GetService('infoPanel')
    svc.ReconstructAllPanels(settingsID=sm.GetService('viewState').GetCurrentView().name)
    blue.synchro.SleepWallclock(2500)
    c = svc.infoPanelContainer
    panel = c.GetPanelByTypeID(InfoPanelSearch.panelTypeID)
    if panel is None:
        return {'fixtureError': 'no search panel'}
    panel.searchEdit.SetValue('Perimeter')
    uthread.new(panel.Search)
    window = None
    for _ in xrange(60):
        blue.synchro.SleepWallclock(250)
        window = find_window()
        if window is not None:
            break
    if window is None:
        return {'fixtureError': 'no search window', 'windows': [safe(lambda: str(w.windowID)) for w in uicore.registry.GetWindows()]}
    blue.synchro.SleepWallclock(1500)
    out = dict(cls=type(window).__name__, caption=safe(lambda: text(window.GetCaption())), windowID=safe(lambda: str(window.windowID)),
               size=safe(lambda: [window.width, window.height]))
    top = []
    safe(lambda: texts_of(window.sr.topParent, top))
    out['top'] = top[:6]
    scroll = safe(lambda: window.scroll)
    nodes = safe(lambda: scroll.GetNodes()) if not isinstance(scroll, basestring) else []
    rows = []
    if isinstance(nodes, list):
        for n in nodes[:40]:
            rows.append(dict(decoClass=safe(lambda: n.decoClass.__name__), label=safe(lambda: text(n.label)),
                             sublevel=safe(lambda: n.sublevel), groupItems=safe(lambda: len(n.groupItems)) if getattr(n, 'groupItems', None) is not None else None,
                             open=safe(lambda: bool(n.open)) if hasattr(n, 'open') else None, itemID=safe(lambda: n.itemID), typeID=safe(lambda: n.typeID)))
    out['rows'] = rows
    out['nodeCount'] = safe(lambda: len(nodes))
    safe(lambda: window.CloseByUser())
    blue.synchro.SleepWallclock(1000)
    out['closed'] = find_window() is None
    safe(lambda: panel.searchEdit.SetValue(''))
    return out

result = safe(measure)
