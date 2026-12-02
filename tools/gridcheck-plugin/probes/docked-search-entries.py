"""The Search info panel's search: the container rebuilt for the current view (as infoPanelSvc.OnViewStateChanged does),
'Perimeter' put in InfoPanelSearch's searchEdit and its Search run in its own tasklet (searchUtil.GetResultsInNewWindow
waits in ListWindow.ShowList for a choice), the window it opens read - caption, header text, its scroll's groups with
their counts and entries' labels -, each closed group opened (its row's OnClick; the client keeps a group's open state) and the entries read (class, label, the row's
texts) with the menu of each class's first entry and of the first station row (its panel's GetMenu), and closed."""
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
    for n in list(nodes)[:8] if isinstance(nodes, list) else []:
        if getattr(n, 'decoClass', None) is not None and n.decoClass.__name__ == 'ListGroup' and getattr(n, 'panel', None) is not None and not getattr(n, 'open', False):
            safe(lambda: n.panel.OnClick())
            blue.synchro.SleepWallclock(600)
    blue.synchro.SleepWallclock(1000)
    opened = safe(lambda: scroll.GetNodes())
    entries, menus = [], {}
    for n in (opened if isinstance(opened, list) else [])[:60]:
        cls = safe(lambda: n.decoClass.__name__)
        rowTexts = []
        if getattr(n, 'panel', None) is not None:
            safe(lambda: texts_of(n.panel, rowTexts))
        entries.append(dict(cls=cls, label=safe(lambda: text(getattr(n, 'label', None))), itemID=safe(lambda: getattr(n, 'itemID', None)), typeID=safe(lambda: getattr(n, 'typeID', None)), charID=safe(lambda: getattr(n, 'charID', None)), row=rowTexts[:4]))
        key = cls + ('/station' if cls == 'SolarSystem' and safe(lambda: n.typeID) != 5 else '')
        if cls not in ('ListGroup',) and key not in menus and getattr(n, 'panel', None) is not None:
            m = safe(lambda: n.panel.GetMenu())
            labels = []
            if isinstance(m, (list, tuple)):
                for e in m[:30]:
                    if e is None:
                        labels.append(None)
                        continue
                    t = getattr(e, 'text', None) or getattr(e, 'label', None) or (e[0] if isinstance(e, (list, tuple)) and e else e)
                    labels.append(safe(lambda: text(t if isinstance(t, basestring) else str(t))))
            else:
                labels = m
            menus[key] = dict(label=safe(lambda: text(getattr(n, 'label', None))), menu=labels)
    out['entries'] = entries
    out['menus'] = menus
    safe(lambda: window.CloseByUser())
    blue.synchro.SleepWallclock(1000)
    out['closed'] = find_window() is None
    safe(lambda: panel.searchEdit.SetValue(''))
    return out

result = safe(measure)
