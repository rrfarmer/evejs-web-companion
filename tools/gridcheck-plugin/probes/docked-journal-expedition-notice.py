"""Measure the docked native reaction to an expedition award on the fixture."""

import blue
from eve.client.script.parklife.transmissionMgr import Telecom
from jobboard.client import get_provider, ProviderType


def observe():
    if session.charid != 140000003 or session.stationid != 60012607:
        raise RuntimeError('Start on the disposable Arnon pilot')
    provider = get_provider(ProviderType.ESCALATION_SITES)
    if provider is None:
        raise RuntimeError('Expedition provider unavailable')
    journal = sm.GetService('journal')
    awards = journal.GetEscalations(1)
    tracked = None
    for _ in range(50):
        tracked = next((row for row in awards
                        if provider.get_job_id(row.instanceID) in provider.get_tracked_job_ids()), None)
        if tracked:
            break
        blue.pyos.synchro.SleepWallclock(100)
    if tracked is None:
        raise RuntimeError('No live grant was tracked')
    popup = Telecom.GetIfOpen()
    expanded = sm.GetService('infoPanel').GetExpandedMission()
    job_id = provider.get_job_id(tracked.instanceID)
    return dict(pilot=session.charid, station=session.stationid, instanceID=tracked.instanceID,
                tracked=True, expanded=bool(expanded and expanded.get('missionID') == job_id),
                title=popup.sr.header.text if popup else None,
                text=popup.label.text if popup else None,
                caption=popup.GetCaption() if popup else None)


result = observe()
