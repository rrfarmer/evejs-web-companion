"""The info panels' order (infoPanelSettingsController: settings.char.ui 'InfoPanelModes_<settingsID>', a list of
[panelTypeID, mode] whose order sorts the container's classes): the container rebuilt for the current view (as
infoPanelSvc.OnViewStateChanged does), its saved list, its classes and its bar; then the container's own drag end
path for the Route button dropped on the bar's first slot (OnButtonDragEnd's index arithmetic, MovePanelInFrontOf) and
for the Search button dropped on the last slot, each read; the saved list is restored and the container rebuilt."""
import blue
import copy

def safe(fn):
    try:
        return fn()
    except Exception as exc:
        return 'error: %s' % exc

def read(c):
    from eve.client.script.ui.shared.infoPanels import infoPanelSettingsController as ctl
    from eve.client.script.ui.shared.infoPanels.infoPanelContainer import ButtonIconInfoPanel
    bar = [b.infoPanelCls.__name__ for b in c.iconCont.children if isinstance(b, ButtonIconInfoPanel)]
    return dict(saved=safe(lambda: [list(e) for e in ctl.get_all_info_panel_settings(c.settingsID)]),
                classes=[k.__name__ for k in c.panelClasses], panels=[type(p).__name__ for p in c.mainCont.children], bar=bar)

def drop(c, cls, idx):
    # OnButtonDragEnd with GetDropIconIdx() == idx (the drag over the icons)
    dragId = c.GetCurrentPanelTypes().index(cls.panelTypeID)
    if dragId < idx:
        idx -= 1
    if idx < len(c.mainCont.children):
        oldTypeID = c.mainCont.children[idx].panelTypeID
    else:
        oldTypeID = None
    c.MovePanelInFrontOf(cls, oldTypeID)
    blue.synchro.SleepWallclock(2000)
    return dict(idx=idx, oldTypeID=oldTypeID)

def measure():
    from eve.client.script.ui.shared.infoPanels import infoPanelSettingsController as ctl
    from eve.client.script.ui.shared.infoPanels.infoPanelRoute import InfoPanelRoute
    from eve.client.script.ui.shared.infoPanels.infoPanelSearch import InfoPanelSearch
    svc = sm.GetService('infoPanel')
    view = sm.GetService('viewState').GetCurrentView().name
    svc.ReconstructAllPanels(settingsID=view)
    blue.synchro.SleepWallclock(2500)
    c = svc.infoPanelContainer
    out = dict(view=view, settingsID=str(c.settingsID), key=ctl.get_info_panel_settings_id(c.settingsID))
    original = copy.deepcopy(settings.char.ui.Get(ctl.get_info_panel_settings_id(c.settingsID), []))
    out['rawSaved'] = safe(lambda: [list(e) for e in original])
    out['start'] = read(c)
    try:
        out['routeToFirst'] = safe(lambda: drop(c, InfoPanelRoute, 0))
        out['afterRoute'] = read(c)
        out['searchToLast'] = safe(lambda: drop(c, InfoPanelSearch, len(c.iconCont.children)))
        out['afterSearch'] = read(c)
    finally:
        ctl.save_info_panel_setting(c.settingsID, original)
        c._ReconstructPanels(animate=False)
        blue.synchro.SleepWallclock(1500)
        out['restored'] = read(c)
    return out

result = safe(measure)
