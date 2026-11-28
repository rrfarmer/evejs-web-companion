"""Read the native Alliance Members menu for the current corporation."""
from carbonui.control.contextMenu.menuDataFactory import CreateMenuDataFromRawTuples
from eve.client.script.ui.shared.neocom.corporation.corporationWindow import CorporationWindow, CorpPanel
from eve.client.script.ui.shared.neocom.wallet.transferMoneyWnd import TransferMoneyWnd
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
    if globals().get('owner_actions', False):
        addressbook = sm.GetService('addressbook')
        is_listed = addressbook.IsInAddressBook
        is_blocked = addressbook.IsBlocked
        try:
            addressbook.IsInAddressBook = lambda owner, scope=None: True if owner == session.corpid and scope == 'contact' else is_listed(owner, scope)
            addressbook.IsBlocked = lambda owner: True if owner == session.corpid else is_blocked(owner)
            result['listed_and_blocked_menu'] = read_menu(CreateMenuDataFromRawTuples(panel.GetMemberMenu(entry)))
        finally:
            addressbook.IsInAddressBook = is_listed
            addressbook.IsBlocked = is_blocked
        money = next(action for action in menu.GetEntries() if action is not None and action.GetActionID() == 'UI/Commands/GiveMoney')
        if TransferMoneyWnd.GetIfOpen() is not None:
            raise RuntimeError('Close the existing transfer draft before measuring Give Money')
        money.ExecuteFunction()
        transfer = TransferMoneyWnd.GetIfOpen()
        try:
            result['transfer'] = {'from': transfer.fromID, 'to': transfer.toID,
                                  'from_account': bool(transfer.showFromAccount),
                                  'to_account': bool(transfer.showToAccount)}
        finally:
            if transfer is not None:
                transfer.Close()
finally:
    if existing is None:
        window.Close()
