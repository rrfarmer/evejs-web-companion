"""Read the native details window opened for the other staged fleet pilot."""
import blue
import localization
from jobboard.client import get_job_board_service, open_mission
from jobboard.client.features.agent_missions import AgentMissionsJobProvider
from jobboard.client.features.agent_missions.page import AgentMissionPage
from jobboard.client.ui.job_board_window import JobBoardWindow, JobDetailsWindow


def descendants(root):
    for child in getattr(root, 'children', ()):
        yield child
        for nested in descendants(child):
            yield nested


def observe():
    if session.charid != 140000006 or session.stationid != 60000457 or not session.fleetid:
        raise RuntimeError('Expected the docked two-pilot fixture')
    agent_id, owner_id = 3017115, 140000003
    service = get_job_board_service()
    provider = service.get_provider(AgentMissionsJobProvider.PROVIDER_ID)
    if provider is None:
        raise RuntimeError('Agent mission provider unavailable')
    enabled = provider._enabled
    job_id = provider.get_job_id('%s_%s' % (agent_id, owner_id))
    board = JobBoardWindow.GetIfOpen()
    win = None
    try:
        if not enabled:
            provider._update_provider_state(True)
        provider.fetch_fleet_members_mission(agent_id, owner_id)
        measured = provider.get_job(job_id)
        if measured is None:
            raise RuntimeError('Authorized fleetmate mission was not registered')
        open_mission(agent_id, owner_id)
        for unused in xrange(50):
            wins = uicore.registry.GetWindowsByClass(JobDetailsWindow)
            win = next((item for item in wins if item.job_id == job_id), None)
            page = next((node for node in descendants(win) if isinstance(node, AgentMissionPage)), None) if win else None
            if page:
                break
            blue.pyos.synchro.SleepWallclock(200)
        else:
            raise RuntimeError('Fleetmate details page did not render: window=%s job=%s' % (bool(win), measured.job_id))
        job = page.job
        state_info = job.get_state_info()
        return dict(pilot=session.charid, owner=job._character_id, station=session.stationid,
                    fleetID=session.fleetid, language=localization.util.GetLanguageID(), contentID=job.content_id,
                    caption=unicode(win.GetCaption()), ownerStatus=unicode(state_info['text']),
                    detail=job_id, unchangedBoard=JobBoardWindow.GetIfOpen() is board,
                    actionCount=len(job.get_cta_buttons()), trackable=job.is_trackable, state=job.state)
    finally:
        if win and not win.destroyed:
            win.Close()
        if not enabled:
            provider._update_provider_state(False)


result = observe()
