"""Measure the native Opportunities projection for a temporary expedition row."""

import gametime
from jobboard.client.feature_flag import are_escalation_sites_in_job_board_available
from jobboard.client.features.dungeons.escalation_sites.job import EscalationSiteJob
from jobboard.client.features.dungeons.escalation_sites.provider import EscalationSitesProvider
from localization import GetByLabel
from utillib import KeyVal


def observe():
    if session.charid != 140000003 or session.stationid != 60012607:
        raise RuntimeError('Launch the disposable Arnon observer')
    journal = sm.GetService('journal')
    live = journal.GetEscalations(1)
    if len(live):
        raise RuntimeError('Expected an empty live expedition list before projection')
    expected = list(live.header)
    ticks = gametime.GetWallclockTime() + 36000000000L
    dungeon = KeyVal(instanceID=7014835, destDungeonID=10977, solarSystemID=30000142)
    row = [7014835, dungeon, None, KeyVal(dungeonID=10977), 234621, ticks]
    previous = journal.escalationRowset
    try:
        from eve.common.script.sys.rowset import Rowset
        journal.escalationRowset = Rowset(expected, [row])
        provider = KeyVal(_construct_escalation_info=lambda entry:
                          EscalationSitesProvider._construct_escalation_info.__func__(None, entry))
        jobs = EscalationSitesProvider._get_all_content.__func__(provider)
    finally:
        journal.escalationRowset = previous
    return dict(station=session.stationid, header=expected, liveRows=len(live), projected=jobs,
                enabled=are_escalation_sites_in_job_board_available(),
                linkable=EscalationSiteJob.is_linkable.fget(None),
                active=EscalationSiteJob.is_available_in_active.fget(None),
                featureHint=GetByLabel('UI/Opportunities/VisibilityEscalations'))


result = observe()
