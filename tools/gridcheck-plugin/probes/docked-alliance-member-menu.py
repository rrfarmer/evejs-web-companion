"""Read the native Alliance Members menu for the current corporation."""
from carbonui.control.contextMenu.menuDataFactory import CreateMenuDataFromRawTuples
from eve.common.lib import appConst
from eve.client.script.ui.shared.neocom.corporation.corporationWindow import CorporationWindow, CorpPanel
from eve.client.script.ui.shared.neocom.corporation.war.warDeclare import WarDeclareWnd
from eve.client.script.ui.shared.neocom.wallet.transferMoneyWnd import TransferMoneyWnd
from eveservices.menu import GetMenuService
from utillib import KeyVal

def read_menu(menu):
    return [{'label': unicode(entry.GetText()),
             'children': read_menu(entry.GetSubMenuData()) if entry.HasSubMenuData() and not entry.IsSubMenuDynamic() else []}
            for entry in menu.GetEntries() if entry is not None]

def organization_matrix(panel, entry):
    menu_globals = GetMenuService().GetMenuFromItemIDTypeID.im_func.func_globals
    had_session = 'session' in menu_globals
    original_session = menu_globals.get('session')
    addressbook = sm.GetService('addressbook')
    is_listed = addressbook.IsInAddressBook
    own_corp = session.corpid
    executor = sm.GetService('alliance').GetAlliance(session.allianceid).executorCorpID
    if not executor or executor != own_corp:
        raise RuntimeError('Run the organization matrix as a member of the executor corporation')
    cases = [('executor-member', own_corp, 0),
             ('executor-diplomat', own_corp, appConst.corpRoleDiplomat),
             ('executor-director', own_corp, appConst.corpRoleDirector),
             ('non-executor-diplomat', own_corp + 1, appConst.corpRoleDiplomat)]
    rows = []
    try:
        for name, corporation, role in cases:
            menu_globals['session'] = KeyVal(charid=session.charid, corpid=corporation, allianceid=session.allianceid,
                                            corprole=role, role=session.role)
            for saved in (False, True):
                addressbook.IsInAddressBook = lambda owner, scope=None: saved if owner == own_corp and scope in ('corpcontact', 'alliancecontact') else is_listed(owner, scope)
                menu = CreateMenuDataFromRawTuples(panel.GetMemberMenu(entry))
                rows.append({'case': name, 'saved': saved, 'menu': read_menu(menu)})
    finally:
        addressbook.IsInAddressBook = is_listed
        if had_session:
            menu_globals['session'] = original_session
        else:
            del menu_globals['session']
    return rows

def read_war_actions(panel, target):
    menu_globals = GetMenuService().GetMenuFromItemIDTypeID.im_func.func_globals
    had_session = 'session' in menu_globals
    original_session = menu_globals.get('session')
    war_permit = sm.GetService('warPermit')
    source_status = war_permit.GetMyCorpsWarPermitStatus
    target_status = war_permit.GetWarPermitStatusForCorp
    label = 'UI/Corporations/CorporationWindow/Alliances/Rankings/DeclareWar'

    def offer(role, corporation):
        menu_globals['session'] = KeyVal(charid=session.charid, corpid=session.corpid, allianceid=session.allianceid,
                                         corprole=role, role=session.role)
        row = KeyVal(sr=KeyVal(node=KeyVal(corporationID=corporation)))
        menu = CreateMenuDataFromRawTuples(panel.GetMemberMenu(row))
        return next((entry for entry in menu.GetEntries() if entry is not None and entry.GetActionID() == label), None)

    try:
        director = appConst.corpRoleDirector
        checks = {'source_permit': bool(source_status()), 'target_permit': bool(target_status(target)),
                  'live_permits': offer(director, target) is not None}
        war_permit.GetMyCorpsWarPermitStatus = lambda: False
        war_permit.GetWarPermitStatusForCorp = lambda corporation: True
        checks['without_source_permit'] = offer(director, target) is not None
        war_permit.GetMyCorpsWarPermitStatus = lambda: True
        war_permit.GetWarPermitStatusForCorp = lambda corporation: False
        checks['without_target_permit'] = offer(director, target) is not None
        war_permit.GetWarPermitStatusForCorp = lambda corporation: True
        checks['without_director'] = offer(appConst.corpRoleDiplomat, target) is not None
        checks['own_corporation'] = offer(director, session.corpid) is not None
        action = offer(director, target)
        checks['both_permits'] = action is not None
        if action is not None:
            if WarDeclareWnd.GetIfOpen() is not None:
                raise RuntimeError('Close the existing war draft before measuring Declare War')
            action.ExecuteFunction()
            draft = WarDeclareWnd.GetIfOpen()
            if draft is None:
                raise RuntimeError('Declare War did not open the draft')
            try:
                controller = draft.warDeclareController
                checks['draft'] = {'input': unicode(draft.currentPageUI.inpt.GetValue()),
                                   'exact': bool(controller.GetExactCheckedValue()), 'defender': controller.GetDefenderID(),
                                   'attacker': controller.GetAttackerID(), 'war_type': controller.GetWarType()}
            finally:
                draft.Close()
        return checks
    finally:
        war_permit.GetMyCorpsWarPermitStatus = source_status
        war_permit.GetWarPermitStatusForCorp = target_status
        if had_session:
            menu_globals['session'] = original_session
        else:
            del menu_globals['session']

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
    if globals().get('organization_actions', False):
        result['organization_actions'] = organization_matrix(panel, entry)
    if globals().get('war_target', None):
        result['war_target'] = int(war_target)
        result['war_actions'] = read_war_actions(panel, result['war_target'])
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
