"""Both search windows open together: the container rebuilt for the current view, the Search info panel's search and the
Route panel's location search each run for 'Perimeter' in its own tasklet (ListWindow.ShowList: minw 340, minh 400, its
Close button), then each window's place and size (left, top, width, height, minsize), the desktop's size, its stack
state and its bottom buttons read; both closed after."""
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
    return unicode(v)[:120].encode('utf-8')

def window_by_id(name):
    for w in uicore.registry.GetWindows():
        if safe(lambda: str(w.windowID)) == name:
            return w
    return None

def buttons_of(w):
    found = []
    def walk(o, depth=0):
        if depth > 12:
            return
        if type(o).__name__ in ('Button', 'ButtonCore'):
            found.append(safe(lambda: text(o.label if hasattr(o, 'label') else o.text)))
        for c in (getattr(o, 'children', None) or []):
            walk(c, depth + 1)
    walk(w)
    return found

def read(w):
    return dict(left=safe(lambda: w.left), top=safe(lambda: w.top), width=safe(lambda: w.width), height=safe(lambda: w.height),
                abs=safe(lambda: list(w.GetAbsolute())), minsize=safe(lambda: list(w.minsize)), stacked=safe(lambda: bool(w.stack)),
                caption=safe(lambda: text(w.GetCaption())), buttons=buttons_of(w))

def measure():
    from eve.client.script.ui.shared.infoPanels.infoPanelSearch import InfoPanelSearch
    from eve.client.script.ui.shared.infoPanels.infoPanelRoute import InfoPanelRoute
    svc = sm.GetService('infoPanel')
    svc.ReconstructAllPanels(settingsID=sm.GetService('viewState').GetCurrentView().name)
    blue.synchro.SleepWallclock(2500)
    c = svc.infoPanelContainer
    out = dict(desktop=safe(lambda: [uicore.desktop.width, uicore.desktop.height]))
    search = c.GetPanelByTypeID(InfoPanelSearch.panelTypeID)
    search.searchEdit.SetValue('Perimeter')
    uthread.new(search.Search)
    for _ in xrange(40):
        blue.synchro.SleepWallclock(250)
        if window_by_id('mySearch') is not None:
            break
    blue.synchro.SleepWallclock(1000)
    first = window_by_id('mySearch')
    out['panelAlone'] = safe(lambda: read(first)) if first is not None else None
    route = c.GetPanelByTypeID(InfoPanelRoute.panelTypeID)
    hb = route.headerButton
    hb.ExpandMenu()
    blue.synchro.SleepWallclock(1500)
    menu = hb._menu() if hb._menu else None
    edits = []
    def find_edit(o, depth=0):
        if depth > 10 or edits:
            return
        if type(o).__name__ == 'SingleLineEditText' and safe(lambda: str(o.name)) == 'searchbox':
            edits.append(o)
            return
        for cc in (getattr(o, 'children', None) or []):
            find_edit(cc, depth + 1)
    if menu is not None:
        find_edit(menu)
    if edits:
        edits[0].SetValue('Perimeter')
        uthread.new(route.SearchForLocation, edits[0], edits[0].parent)
        for _ in xrange(40):
            blue.synchro.SleepWallclock(250)
            if window_by_id('addressBookSearch') is not None:
                break
        blue.synchro.SleepWallclock(1000)
    second = window_by_id('addressBookSearch')
    out['panel'] = safe(lambda: read(window_by_id('mySearch'))) if window_by_id('mySearch') is not None else None
    out['route'] = safe(lambda: read(second)) if second is not None else None
    for name in ('mySearch', 'addressBookSearch'):
        w = window_by_id(name)
        if w is not None:
            safe(lambda: w.CloseByUser())
    blue.synchro.SleepWallclock(800)
    out['closed'] = window_by_id('mySearch') is None and window_by_id('addressBookSearch') is None
    safe(lambda: search.searchEdit.SetValue(''))
    return out

result = safe(measure)
