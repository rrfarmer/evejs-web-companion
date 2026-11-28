"""Measure the installed Corporation window's per-tab selection and reopen behavior."""
from eve.client.script.ui.shared.neocom.corporation import corpUISettings
from eve.client.script.ui.shared.neocom.corporation.corporationWindow import CorporationWindow, CorpPanel

if session.stationid is None and session.structureid is None:
    raise RuntimeError('Dock before measuring Corporation tab selections')
if CorporationWindow.GetIfOpen() is not None:
    raise RuntimeError('Close Corporation before measuring reopen')
settings_to_restore = [corpUISettings.corp_window_selected_panel_setting,
                       corpUISettings.corp_window_corp_tab_selected_panel_setting,
                       corpUISettings.corp_window_alliance_tab_selected_panel_setting,
                       corpUISettings.corp_window_admin_tab_selected_panel_setting]
saved = [setting.get() for setting in settings_to_restore]
window = None
try:
    window = CorporationWindow.Open()
    window.SelectPanel(CorpPanel.WARS)
    window.SelectPanel(CorpPanel.ALLIANCES_BROWSE_ALL)
    window.on_header_tabgroup(CorpPanel.CORPORATION, None)
    corp = window.get_selected_panel_id()
    window.on_header_tabgroup(CorpPanel.ALLIANCES, None)
    alliance = window.get_selected_panel_id()
    window.Close()
    window = CorporationWindow.Open()
    result = {'character': session.charid, 'station': session.stationid, 'corporation': corp,
              'alliance': alliance, 'reopened': window.get_selected_panel_id(),
              'saved': [setting.get() for setting in settings_to_restore]}
finally:
    if window is not None and not window.destroyed:
        window.Close()
    for setting, previous in zip(settings_to_restore, saved):
        if setting.get() != previous:
            setting.set(previous)
