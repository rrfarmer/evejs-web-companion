"""Read the installed Alliance Members commands and capture their arguments without writes."""
from carbonui import uiconst
from carbonui.control.contextMenu.menuDataFactory import CreateMenuDataFromRawTuples
from eve.client.script.ui.shared.neocom.Alliances import all_ui_members
from eve.client.script.ui.shared.neocom.corporation.corporationWindow import CorporationWindow, CorpPanel
from localization import GetByLabel
from utillib import KeyVal

target_id = int(target)
if session.stationid is None or session.allianceid is None or target_id == session.corpid:
    raise RuntimeError('Dock an alliance member and supply the other corporation as target')

def command(panel, label):
    row = KeyVal(sr=KeyVal(node=KeyVal(corporationID=target_id)))
    menu = CreateMenuDataFromRawTuples(panel.GetMemberMenu(row))
    parent = next(entry for entry in menu.GetEntries() if entry is not None and entry.GetText() == label)
    children = [entry for entry in parent.GetSubMenuData().GetEntries() if entry is not None]
    if len(children) != 1:
        raise RuntimeError('Expected one command beneath ' + label)
    return children[0]

existing = CorporationWindow.GetIfOpen()
window = CorporationWindow.Open()
alliance = sm.GetService('alliance')
delete_member = alliance.DeleteMember
declare_support = alliance.DeclareExecutorSupport
get_members = alliance.GetMembers
prompt = all_ui_members.prompt_player_fsd_dialog
hybrid = all_ui_members.uix.HybridWnd
try:
    panel = window.panels[CorpPanel.ALLIANCES_MEMBERS]
    prefix = 'UI/Corporations/CorporationWindow/Alliances/Members/'
    kick = command(panel, GetByLabel(prefix + 'KickMember'))
    support = command(panel, GetByLabel(prefix + 'DeclareSupport'))
    calls = []
    prompts = []
    forms = []

    def answer(answer_id):
        def callback(message, values, buttons):
            prompts.append({'message': message, 'yes_no': buttons == uiconst.YESNO})
            return answer_id
        return callback

    def choose(fields, caption, *args):
        forms.append({'caption': unicode(caption), 'options': [{'corporation': field['key'],
                                                             'selected': bool(field['setvalue'])}
                                                            for field in fields if field.get('group') == 'members']})
        return {'members': target_id}

    alliance.DeleteMember = lambda corporation: calls.append(['remove', corporation])
    alliance.DeclareExecutorSupport = lambda corporation: calls.append(['support', corporation])
    all_ui_members.prompt_player_fsd_dialog = answer(uiconst.ID_NO)
    kick.ExecuteFunction()
    canceled_calls = list(calls)
    all_ui_members.prompt_player_fsd_dialog = answer(uiconst.ID_YES)
    kick.ExecuteFunction()
    support.ExecuteFunction()
    alliance.GetMembers = lambda: {session.corpid: KeyVal(corporationID=session.corpid, chosenExecutorID=session.corpid),
                                   target_id: KeyVal(corporationID=target_id, chosenExecutorID=session.corpid)}
    all_ui_members.uix.HybridWnd = choose
    panel.DeclareSupportForm()
    result = {'station': session.stationid, 'alliance': session.allianceid, 'corporation': session.corpid, 'target': target_id,
              'kick': unicode(kick.GetText()), 'support': unicode(support.GetText()), 'prompts': prompts,
              'canceled_calls': canceled_calls, 'calls': calls, 'forms': forms}
finally:
    alliance.DeleteMember = delete_member
    alliance.DeclareExecutorSupport = declare_support
    alliance.GetMembers = get_members
    all_ui_members.prompt_player_fsd_dialog = prompt
    all_ui_members.uix.HybridWnd = hybrid
    if existing is None:
        window.Close()
