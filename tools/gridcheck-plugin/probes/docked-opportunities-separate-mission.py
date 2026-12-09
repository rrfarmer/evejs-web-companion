"""Measure the isolated Opportunities mission details window opened by Shift."""
import blue
import localization
from jobboard.client import get_agent_mission_job, get_job_board_service
from jobboard.client.features.agent_missions import AgentMissionsJobProvider
from jobboard.client.ui.job_board_window import JobBoardWindow, JobDetailsWindow


def observe():
    if session.stationid != 60000457:
        raise RuntimeError('Start docked at the staged Niyabainen station')
    service = get_job_board_service()
    provider = service.get_provider(AgentMissionsJobProvider.PROVIDER_ID)
    if provider is None:
        raise RuntimeError('Opportunities mission provider unavailable')
    if JobBoardWindow.GetIfOpen() or uicore.registry.GetWindowsByClass(JobDetailsWindow):
        raise RuntimeError('Close existing Opportunities windows before measuring')
    enabled = provider._enabled
    try:
        if not enabled:
            provider._update_provider_state(True)
        provider.refresh_jobs()
        job = get_agent_mission_job(3017115)
        if job is None or job.content_id != 15553 or not job.is_offered:
            raise RuntimeError('Start with the pending Materials For War Preparation offer')
        service.open_job(job.job_id, instanced=False)
        blue.pyos.synchro.SleepWallclock(600)
        board = JobBoardWindow.GetIfOpen()
        service.open_job(job.job_id, instanced=True)
        blue.pyos.synchro.SleepWallclock(700)
        matching = [window for window in uicore.registry.GetWindowsByClass(JobDetailsWindow) if window.job_id == job.job_id]
        if len(matching) != 1 or not board:
            raise RuntimeError('Separate window and Opportunities board did not open')
        details = matching[0]
        service.open_job(job.job_id, instanced=True)
        blue.pyos.synchro.SleepWallclock(250)
        reopened = [window for window in uicore.registry.GetWindowsByClass(JobDetailsWindow) if window.job_id == job.job_id]
        size = [details.width, details.height]
        caption = unicode(details.GetCaption())
        same_board = JobBoardWindow.GetIfOpen() is board
        board.Close()
        separate_survived = not details.destroyed
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    contentID=job.content_id, caption=caption, size=size, minimum=list(details.default_minSize),
                    widthDefault=details.default_width, heightDefault=details.default_height,
                    reused=len(reopened) == 1 and reopened[0] is details, sameBoard=same_board,
                    survivesBoardClose=separate_survived, state=job.state)
    finally:
        for window in uicore.registry.GetWindowsByClass(JobDetailsWindow):
            window.Close()
        board = JobBoardWindow.GetIfOpen()
        if board:
            board.Close()
        if not enabled:
            provider._update_provider_state(False)


result = observe()
