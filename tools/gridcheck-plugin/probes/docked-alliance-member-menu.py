"""Read the native Alliance Members menu for the current corporation."""
from carbonui.control.contextMenu.menuDataFactory import CreateMenuDataFromRawTuples
from eve.client.script.ui.shared.neocom.corporation.corporationWindow import CorporationWindow, CorpPanel
from utillib import KeyVal

def read_menu(menu):
    return [{'label': unicode(entry.GetText()),
             'children': read_menu(entry.GetSubMenuData()) if entry.HasSubMenuData() and not entry.IsSubMenuDynamic() else []}
            for entry in menu.GetEntries() if entry is not None]

if session.allianceid is None or (session.stationid is None and session.structureid is None):
    raise RuntimeError('Dock an alliance member before measuring the row menu')

existing = CorporationWindow.GetIfOpen()
window = CorporationWindow.Open()
try:
    panel = window.panels[CorpPanel.ALLIANCES_MEMBERS]
    # The installed legacy server may not populate the scroll. The menu builder only reads the row's corporation ID.
    entry = KeyVal(sr=KeyVal(node=KeyVal(corporationID=session.corpid)))
    menu = CreateMenuDataFromRawTuples(panel.GetMemberMenu(entry))
    result = {'character': session.charid, 'corporation': session.corpid, 'alliance': session.allianceid,
              'station': session.stationid, 'roles': str(session.corprole), 'menu': read_menu(menu)}
finally:
    if existing is None:
        window.Close()
