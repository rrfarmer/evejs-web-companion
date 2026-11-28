"""Read the installed corporation EverMarks donation rules at the membership cutoff."""
from appConst import corpHeraldry
from corporation.common import FLAG_MIN_ALLIANCE_MEMBERSHIP_DURATION_FOR_EM_DONATION_DEFAULT
from eve.client.script.ui.shared.neocom.wallet.panels.corp.corpDonateEMPanel import CorpDonateEMPanel
from localization import GetByLabel
from utillib import KeyVal

if not session.stationid or not session.allianceid:
    raise RuntimeError('Run as a docked corporation pilot with an alliance')
evaluate = CorpDonateEMPanel._evaluate_can_make_donations.im_func
module = evaluate.func_globals
keys = ('sm', 'session')
saved = dict((key, module[key]) for key in keys if key in module)
minimum = FLAG_MIN_ALLIANCE_MEMBERSHIP_DURATION_FOR_EM_DONATION_DEFAULT
executor, member = session.corpid, 98000004
alliance_id = session.allianceid
station_id = session.stationid
cases = []
try:
    for owner, days in [(member, minimum - 1), (member, minimum), (executor, minimum)]:
        reads = []
        def tenure(alliance, corporation):
            reads.append(['tenure', alliance, corporation])
            return days
        def eligible(alliance, cutoff):
            reads.append(['members', alliance, cutoff])
            return [member]
        registry = KeyVal(GetDaysInAlliance=tenure, GetAllianceMembersOlderThan=eligible)
        alliance = KeyVal(GetAlliance=lambda alliance: KeyVal(executorCorpID=executor))
        module['sm'] = KeyVal(RemoteSvc=lambda name: registry, GetService=lambda name: alliance)
        module['session'] = KeyVal(allianceid=alliance_id, corpid=owner)
        panel = KeyVal(_min_membership_days=minimum)
        evaluate(panel)
        cases.append({'owner': owner, 'days': days, 'eligible': panel._can_make_donations,
                      'executor': panel._is_exec_corp, 'selected': panel._selected_corp_id,
                      'members': panel._member_corps, 'reads': reads})
    result = {'station': station_id, 'alliance': alliance_id, 'issuer': corpHeraldry,
              'minimum': minimum, 'cases': cases,
              'confirmation': unicode(GetByLabel('UI/Wallet/WalletWindow/CorpEMTransactionConfirmation',
                                                 amount='3', corpName='Elysian Industries'))}
finally:
    for key in keys:
        if key in saved:
            module[key] = saved[key]
        else:
            module.pop(key, None)
