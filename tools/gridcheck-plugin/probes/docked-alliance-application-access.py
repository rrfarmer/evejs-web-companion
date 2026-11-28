"""Read the installed Alliance Applications tab gates and empty states."""
from carbonui import uiconst
from eve.client.script.ui.shared.neocom.Alliances import all_ui_applications
from eve.common.lib import appConst
from utillib import KeyVal

if not session.stationid or not session.allianceid:
    raise RuntimeError('Run from a docked player corporation in an alliance')

alliance = sm.GetService('alliance')
corp = sm.GetService('corp')
incoming = alliance.GetApplications
outgoing = corp.GetAllianceApplications
show_alliance = all_ui_applications.FormAlliancesApplications.ShowAllianceApplications.im_func
show_mine = all_ui_applications.FormAlliancesApplications.ShowMyApplications.im_func
module = show_alliance.func_globals
had_session = 'session' in module
original_session = module.get('session')
try:
    calls = []
    hints = []
    def read_incoming(rejected):
        calls.append(['incoming', bool(rejected)])
        return {}
    def read_outgoing():
        calls.append(['outgoing'])
        return {}
    def load(**options):
        hints.append(unicode(options.get('noContentHint', '')))
    alliance.GetApplications = read_incoming
    corp.GetAllianceApplications = read_outgoing
    panel = KeyVal(destroyed=False, sr=KeyVal(scroll=KeyVal(Load=load), rejectedContainer=KeyVal(state=None)))
    matrix = []
    for group, alliance_id in [('unaffiliated', None), ('affiliated', session.allianceid)]:
        for authority, role in [('member', 0), ('director', appConst.corpRoleDirector)]:
            module['session'] = KeyVal(corpid=session.corpid, allianceid=alliance_id, corprole=role)
            for tab in ('alliance', 'mine'):
                del calls[:]
                del hints[:]
                if tab == 'alliance':
                    show_alliance(panel, True)
                else:
                    show_mine(panel)
                matrix.append({'group': group, 'authority': authority, 'tab': tab, 'hint': hints[-1],
                               'show_rejected': panel.sr.rejectedContainer.state != uiconst.UI_HIDDEN,
                               'reads': list(calls)})
    result = {'station': session.stationid, 'alliance': session.allianceid, 'corporation': session.corpid, 'matrix': matrix}
finally:
    alliance.GetApplications = incoming
    corp.GetAllianceApplications = outgoing
    if had_session:
        module['session'] = original_session
    else:
        module.pop('session', None)
