"""Read the installed Personal EverMarks panel at both alliance tenure cutoffs."""
import blue
from appConst import DAY, corpHeraldry
from corporation.common import FLAG_MIN_ALLIANCE_MEMBERSHIP_DURATION_FOR_EM_DONATION_DEFAULT
from eve.client.script.ui.shared.neocom.wallet.panels.personal.personalDonateEMPanel import PersonalDonateEMPanel
from localization import GetByLabel
from utillib import KeyVal

if not session.stationid or not session.allianceid:
    raise RuntimeError('Run docked as an alliance member')

evaluate = PersonalDonateEMPanel._evaluate_can_make_donations.im_func
check_membership = PersonalDonateEMPanel._is_corp_membership_valid.im_func
module = evaluate.func_globals
keys = ('sm', 'session')
saved = dict((key, module[key]) for key in keys if key in module)
minimum = FLAG_MIN_ALLIANCE_MEMBERSHIP_DURATION_FOR_EM_DONATION_DEFAULT
executor = session.corpid
member = 98000004
alliance_id, station_id, pilot_id = session.allianceid, session.stationid, session.charid
cases = []
try:
    for pilot_days, member_days, executor_days in [
        (minimum - 1, minimum, minimum),
        (minimum, minimum - 1, minimum),
        (minimum, minimum, minimum - 1),
        (minimum, minimum, minimum),
    ]:
        reads = []

        def tenure(alliance_id, corporation_id):
            reads.append(corporation_id)
            return member_days if corporation_id == member else executor_days

        registry = KeyVal(GetDaysInAlliance=tenure)
        joined = blue.os.GetWallclockTime() - pilot_days * DAY
        char_mgr = KeyVal(GetPrivateInfoOnCorpChange=lambda char_id: KeyVal(corporationDateTime=joined))
        alliance = KeyVal(GetAlliance=lambda alliance_id: KeyVal(executorCorpID=executor))
        module['sm'] = KeyVal(RemoteSvc=lambda name: {'allianceRegistry': registry, 'charMgr': char_mgr}[name],
                              GetService=lambda name: alliance)
        module['session'] = KeyVal(allianceid=alliance_id, corpid=member, charid=pilot_id)
        panel = KeyVal(_min_membership_days=minimum, _available_corps=[])
        panel._is_corp_membership_valid = lambda: check_membership(panel)
        evaluate(panel)
        cases.append({'days': [pilot_days, member_days, executor_days],
                      'eligible': panel._can_make_donations, 'selected': panel._selected_corp_id,
                      'recipients': panel._available_corps, 'tenure_reads': reads})
    result = {'station': station_id, 'alliance': alliance_id, 'issuer': corpHeraldry,
              'minimum': minimum, 'cases': cases,
              'confirm_executor': unicode(GetByLabel('UI/Wallet/WalletWindow/CorpEMTransactionConfirmation',
                                                      amount='3', corpName='Elysian Industries'))}
finally:
    for key in keys:
        if key in saved:
            module[key] = saved[key]
        else:
            module.pop(key, None)
