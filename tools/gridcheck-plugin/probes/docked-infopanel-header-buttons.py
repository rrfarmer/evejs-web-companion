"""Each shown info panel's header button (InfoPanelBase.ConstructHeaderButton: a UtilMenu of the panel's settings, or a
ButtonIcon) and the info panel container's icon bar buttons (ButtonIconInfoPanel): class, name, hint, state, texture; and the UI
hider's active template with whether it hides the Route and Search panels (ConstructTopIcon skips a hidden panel);
nothing is clicked. With RECONSTRUCT the info panel service first rebuilds its container for the current view
(infoPanelSvc.ReconstructAllPanels, as its OnViewStateChanged does), and the container's settingsID before is kept."""
import blue
RECONSTRUCT = True

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def text(v):
    if v is None:
        return None
    return unicode(v)[:120].encode('utf-8')

def describe(b):
    return dict(cls=type(b).__name__, name=safe(lambda: str(b.name)), hint=safe(lambda: text(b.hint)),
                getHint=safe(lambda: text(b.GetHint())) if hasattr(b, 'GetHint') else None,
                state=safe(lambda: int(b.state)), display=safe(lambda: bool(b.display)),
                texture=safe(lambda: str(getattr(b, 'texturePath', None) or getattr(getattr(b, 'icon', None), 'texturePath', None))))

def measure():
    before = None
    if RECONSTRUCT:
        svc = sm.GetService('infoPanel')
        before = safe(lambda: str(svc.infoPanelContainer.settingsID))
        svc.ReconstructAllPanels(settingsID=sm.GetService('viewState').GetCurrentView().name)
        blue.synchro.SleepWallclock(3000)
    from eve.client.script.ui.shared.infoPanels.InfoPanelBase import InfoPanelBase
    from eve.client.script.ui.shared.infoPanels.infoPanelContainer import ButtonIconInfoPanel
    panels, bar, containers = [], [], []
    def walk(o, depth):
        if depth > 16:
            return
        if isinstance(o, InfoPanelBase):
            panels.append(o)
        elif isinstance(o, ButtonIconInfoPanel):
            bar.append(o)
        elif type(o).__name__ == 'InfoPanelContainer':
            containers.append(o)
        for c in (getattr(o, 'children', None) or []):
            walk(c, depth + 1)
    walk(uicore.desktop, 0)
    out = []
    for p in panels:
        hb = getattr(p, 'headerButton', None)
        out.append(dict(panel=type(p).__name__, label=safe(lambda: str(getattr(p, 'label', ''))), display=safe(lambda: bool(p.display)),
                        hasSettings=safe(lambda: bool(getattr(p, 'hasSettings', False))),
                        headerButton=describe(hb) if hb is not None else None))
    hider = {}
    try:
        from uihider import get_ui_hider
        h = get_ui_hider()
        from eve.client.script.ui.shared.infoPanels.infoPanelRoute import InfoPanelRoute
        from eve.client.script.ui.shared.infoPanels.infoPanelSearch import InfoPanelSearch
        hider = dict(template=safe(lambda: h._active_template_id), hiddenCount=safe(lambda: len([k for k, v in (h._active_data or {}).items() if v])),
                     route=safe(lambda: [str(InfoPanelRoute.uniqueUiName), bool(h.is_ui_element_hidden(InfoPanelRoute.uniqueUiName))]),
                     search=safe(lambda: [str(InfoPanelSearch.uniqueUiName), bool(h.is_ui_element_hidden(InfoPanelSearch.uniqueUiName))]))
    except Exception as exc:
        hider = 'error: %s' % exc
    return dict(station=session.stationid, settingsIDBefore=before, hider=hider, panels=out, containers=[dict(classes=safe(lambda: [c.__name__ for c in o.panelClasses]), settingsID=safe(lambda: str(o.settingsID)), name=safe(lambda: str(o.name)), parent=safe(lambda: str(o.parent.name)), display=safe(lambda: bool(o.display))) for o in containers], view=safe(lambda: str(sm.GetService('viewState').GetCurrentView().name)), bar=[dict(describe(b), panel=safe(lambda: b.infoPanelCls.__name__)) for b in bar])

result = safe(measure)
