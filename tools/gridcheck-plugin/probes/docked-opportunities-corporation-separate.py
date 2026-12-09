"""Measure separate corporation projects and project cards in detached Opportunities pages."""
import blue
import localization
from carbonui import uiconst
from jobboard.client import get_agent_mission_job, get_job_board_service, job_board_service
from jobboard.client.features.agent_missions import AgentMissionsJobProvider
from jobboard.client.features.corporation_goals.provider import CorporationGoalsProvider
from jobboard.client.features.daily_goals.provider import DailyGoalsProvider
from jobboard.client.features.epic_arcs.provider import EpicArcsProvider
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
        if found is not None:
            return found


def find_window(core, job):
    return next(window for window in core.registry.GetWindowsByClass(JobDetailsWindow) if window.job_id == job.job_id)


def snapshot(window):
    related = find_related(window)
    if related is None:
        raise RuntimeError('Related Opportunities did not appear for %s' % window.job_id)
    return dict(id=window.job_id, caption=unicode(window.GetCaption()), size=[window.width, window.height],
                minimum=list(window.default_minSize),
                cards=[dict(id=job.job_id, name=unicode(job.title)) for job in related._jobs_by_id.values()])


def observe():
    if session.charid != 140000006 or session.stationid != 60012607 or session.corpid != 98000000:
        raise RuntimeError('Start on the staged native Arnon corporation fixture')
    service = get_job_board_service()
    providers = [service.get_provider(cls.PROVIDER_ID) for cls in
                 (AgentMissionsJobProvider, DailyGoalsProvider, EpicArcsProvider, CorporationGoalsProvider)]
    enabled = [provider._enabled for provider in providers]
    core = uicore
    try:
        controller = providers[3]._controller
        controller.get_active_goals()
        for _ in range(16):
            if len(controller.get_cached_active_goals()) >= 2:
                break
            blue.pyos.synchro.SleepWallclock(300)
        for provider in providers:
            if not provider._enabled:
                provider._update_provider_state(True)
            provider.refresh_jobs()
        projects = {unicode(job.title): job for job in providers[3].get_jobs().values() if job.is_available_in_browse}
        arnon, salvage = [projects[name] for name in ('14734 Arnon NPCs', '14734 Salvage')]
        daily = next(job for job in providers[1].get_jobs().values()
                     if job.is_available_in_browse and 'activity_combat' in job.content_tag_ids)
        mission = get_agent_mission_job(3019356)
        service.open_job(mission.job_id, instanced=False)
        blue.pyos.synchro.SleepWallclock(700)
        board = JobBoardWindow.GetIfOpen()
        job_board_service.uicore = ShiftKey(core)
        arnon.on_click()
        blue.pyos.synchro.SleepWallclock(850)
        window = find_window(core, arnon)
        for job in (arnon, salvage, mission, daily):
            job.on_click()
        blue.pyos.synchro.SleepWallclock(1100)
        results = dict(
            pilot=session.charid, station=session.stationid, corporation=session.corpid, language=localization.util.GetLanguageID(),
            arnon=snapshot(window), salvage=snapshot(find_window(core, salvage)),
            mission=snapshot(find_window(core, mission)), daily=snapshot(find_window(core, daily)),
            reused=find_window(core, arnon) is window, boardJob=board.get_open_job_id(),
            openWindows=len(core.registry.GetWindowsByClass(JobDetailsWindow)))
        board.Close()
        results['survivesBoardClose'] = not window.destroyed and not find_window(core, salvage).destroyed
        return results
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
