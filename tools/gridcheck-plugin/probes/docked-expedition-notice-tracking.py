"""Measure native Opportunities tracking when a Journal expedition notice repeats."""
from jobboard.client.features.dungeons.escalation_sites import provider as escalation_provider
from utillib import KeyVal


def observe():
    if not session.stationid:
        raise RuntimeError('Expected a docked pilot')
    journal_rows = len(sm.GetService('journal').GetEscalations(1))
    instance = 7014985
    provider = escalation_provider.EscalationSitesProvider.__new__(escalation_provider.EscalationSitesProvider)
    job_id = provider.get_job_id(instance)
    tracked = {}
    refreshes = []
    expanded = []
    changes = []
    recorded = []
    job = KeyVal(job_id=job_id, instance_id=instance, is_trackable=True, is_tracked=False)

    def set_tracked(value):
        job.is_tracked = value
        changes.append(value)

    job.on_tracked = lambda: set_tracked(True)
    job.on_untracked = lambda: set_tracked(False)
    provider._jobs = {job_id: job}
    provider.instance_ids_to_update = set()
    provider.refresh_jobs = lambda: refreshes.append(True)
    provider.get_tracked_job_ids = lambda: tracked
    provider._set_tracked_job_ids = lambda jobs: None

    def set_expanded(panel, mission_id):
        expanded.append(mission_id)

    info = KeyVal(SetExpandedMission=set_expanded,
                  GetExpandedMission=lambda: {'missionID': expanded[-1]} if expanded else None,
                  UpdateJobBoardPanel=lambda: None)
    get_service = sm.GetService
    signals = escalation_provider.job_board_signals

    def capture(step, instance_id=None):
        before = len(expanded)
        if instance_id is None:
            provider.OnEscalationsDataUpdated()
        else:
            provider.OnEscalatingPathMessage(instance_id)
        provider._on_jobs_refreshed()
        recorded.append(dict(step=step, tracked=job_id in tracked,
                             expanded=job_id in expanded[before:]))

    try:
        sm.GetService = lambda name, *args, **kwargs: info if name == 'infoPanel' else get_service(name, *args, **kwargs)
        escalation_provider.job_board_signals = KeyVal(on_job_state_changed=lambda job: None)
        capture('initial', instance)
        capture('already-tracked', instance)
        provider.remove_tracked_job(job)
        capture('passive-refresh')
        capture('renewed', instance)
        provider.remove_tracked_job(job)
        capture('different-instance', instance + 1)
        return dict(station=session.stationid, liveRows=journal_rows, instance=instance,
                    steps=recorded, changes=changes, refreshes=len(refreshes))
    finally:
        sm.GetService = get_service
        escalation_provider.job_board_signals = signals


result = observe()
