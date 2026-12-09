"""Measure Shift-click and the detached native AIR Daily Goal detail window."""
import blue
import localization
from carbonui import uiconst
from jobboard.client import get_agent_mission_job, get_job_board_service, job_board_service
from jobboard.client.features.agent_missions import AgentMissionsJobProvider
from jobboard.client.features.daily_goals.provider import DailyGoalsProvider
from jobboard.client.ui.card_section import RelatedJobCardSection
from jobboard.client.ui.job_board_window import JobBoardWindow, JobDetailsWindow


class ShiftKey(object):
    def __init__(self, core):
        self.core = core
        self.uilib = self

    def Key(self, key):
        return key == uiconst.VK_SHIFT or self.core.uilib.Key(key)

    def __getattr__(self, name):
        return getattr(self.core, name)


def find_related(root):
    for child in getattr(root, 'children', ()):
        if isinstance(child, RelatedJobCardSection):
            return child
        found = find_related(child)
        if found:
            return found


def observe():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the staged native Arnon fixture')
    service = get_job_board_service()
    providers = [service.get_provider(cls.PROVIDER_ID) for cls in (AgentMissionsJobProvider, DailyGoalsProvider)]
    enabled = [provider._enabled for provider in providers]
    core = uicore
    try:
        for provider in providers:
            if not provider._enabled:
                provider._update_provider_state(True)
            provider.refresh_jobs()
        mission = get_agent_mission_job(3019356)
        goals = [job for job in providers[1].get_jobs().values() if job.is_available_in_browse]
        combat = next(job for job in goals if 'activity_combat' in job.content_tag_ids)
        scan = next(job for job in goals if 'feature_cosmic_signatures' in job.content_tag_ids)
        service.open_job(mission.job_id, instanced=False)
        blue.pyos.synchro.SleepWallclock(700)
        board = JobBoardWindow.GetIfOpen()
        job_board_service.uicore = ShiftKey(core)
        combat.on_click()
        blue.pyos.synchro.SleepWallclock(900)
        details = next(window for window in uicore.registry.GetWindowsByClass(JobDetailsWindow) if window.job_id == combat.job_id)
        related = find_related(details)
        if related is None:
            raise RuntimeError('Related Opportunities did not appear in the detached goal')
        combat.on_click()
        scan.on_click()
        blue.pyos.synchro.SleepWallclock(700)
        windows = uicore.registry.GetWindowsByClass(JobDetailsWindow)
        same = [window for window in windows if window.job_id == combat.job_id]
        scan_window = next(window for window in windows if window.job_id == scan.job_id)
        board_job = board.get_open_job_id()
        board.Close()
        return dict(
            pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
            combat=dict(id=combat.job_id, caption=unicode(details.GetCaption()), size=[details.width, details.height],
                        minimum=list(details.default_minSize), related=list(related._jobs_by_id.keys())),
            scan=dict(id=scan.job_id, caption=unicode(scan_window.GetCaption())),
            reused=len(same) == 1 and same[0] is details, both=len(windows) == 2, boardJob=board_job,
            survivesBoardClose=not details.destroyed and not scan_window.destroyed)
    finally:
        job_board_service.uicore = core
        for window in uicore.registry.GetWindowsByClass(JobDetailsWindow):
            window.Close()
        board = JobBoardWindow.GetIfOpen()
        if board:
            board.Close()
        for provider, was_enabled in zip(providers, enabled):
            if not was_enabled:
                provider._update_provider_state(False)


result = observe()
