"""Measure separate freelance windows and project cards in detached Opportunities pages."""
import blue
import localization
from carbonui import const as uiconst
from carbonui.primitives.container import Container
from jobboard.client import get_agent_mission_job, get_job_board_service, job_board_service
from jobboard.client.features.agent_missions import AgentMissionsJobProvider
from jobboard.client.ui.job_board_window import JobBoardWindow, JobDetailsWindow
from jobboard.client.features.corporation_goals.provider import CorporationGoalsProvider

from jobboard.client.features.daily_goals.provider import DailyGoalsProvider

from jobboard.client.features.freelance_projects.provider import FreelanceProjectsProvider
from jobboard.client.ui.card_section import RelatedJobCardSection


def find_related(root):
    for child in getattr(root, 'children', ()):
        if isinstance(child, RelatedJobCardSection):
            return child
        found = find_related(child)
        if found is not None:
            return found


class ShiftKey(object):
    def __init__(self, core):
        self.core = core
        self.uilib = self

    def Key(self, key):
        return key == uiconst.VK_SHIFT or self.core.uilib.Key(key)

    def __getattr__(self, name):
        return getattr(self.core, name)


def find_window(core, job):
    return next(window for window in core.registry.GetWindowsByClass(JobDetailsWindow) if window.job_id == job.job_id)


def snapshot(window):
    section = find_related(window)
    if section is None:
        raise RuntimeError('Related Opportunities was absent for %s' % window.job_id)
    return dict(id=window.job_id, caption=unicode(window.GetCaption()), size=[window.width, window.height],
                minimum=list(window.default_minSize),
                cards=[dict(id=job.job_id, name=unicode(job.title)) for job in section._jobs_by_id.values()])

def observe():
    if session.charid != 140000006 or session.stationid != 60012607 or session.corpid != 98000000:
        raise RuntimeError('Start on the staged native Arnon corporation fixture')
    service = get_job_board_service()
    providers = [service.get_provider(cls.PROVIDER_ID) for cls in
                 (AgentMissionsJobProvider, DailyGoalsProvider, CorporationGoalsProvider, FreelanceProjectsProvider)]
    enabled = [provider._enabled for provider in providers]
    freelance = providers[3]
    repository = freelance._repository
    host = Container(parent=uicore.layer.main, state=uiconst.UI_HIDDEN)
    viewer = 'gridcheck_freelance_related'
    core = uicore
    try:
        controller = providers[2]._controller
        controller.get_active_goals()
        for _ in range(16):
            if len(controller.get_cached_active_goals()) >= 2:
                break
            blue.pyos.synchro.SleepWallclock(250)
        for provider in providers:
            if not provider._enabled:
                provider._update_provider_state(True)
            provider.refresh_jobs()
        repository.started_viewing(viewer, [session.solarsystemid2])
        repository.request_projects_for_systems([session.solarsystemid2], jumps=0, wait=True)
        for _ in range(24):
            projects = [job for job in freelance.get_jobs().values()
                        if job.is_available_in_browse and unicode(job.title).startswith('14736 ')]
            if len(projects) >= 2:
                break
            blue.pyos.synchro.SleepWallclock(250)
        if len(projects) != 2:
            raise RuntimeError('Expected two staged freelance projects, found %d with %d cached'
                               % (len(projects), len(repository.get_cached_projects())))
        daily = next(job for job in providers[1].get_jobs().values()
                     if job.is_available_in_browse and 'career_path_industrialist' in job.content_tag_ids)
        mission = get_agent_mission_job(3017115)
        corporation_goal = next(job for job in providers[2].get_jobs().values()
                                if job.is_available_in_browse and unicode(job.title) == '14734 Salvage')
        trit = next(project for project in projects if unicode(project.title) == '14736 Tritanium Delivery')
        pyerite = next(project for project in projects if unicode(project.title) == '14736 Pyerite Delivery')
        service.open_job(mission.job_id, instanced=False)
        blue.pyos.synchro.SleepWallclock(650)
        board = JobBoardWindow.GetIfOpen()
        job_board_service.uicore = ShiftKey(core)
        trit.on_click()
        blue.pyos.synchro.SleepWallclock(900)
        existing = find_window(core, trit)
        for job in (trit, pyerite, daily, mission, corporation_goal):
            job.on_click()
        blue.pyos.synchro.SleepWallclock(1200)
        result = dict(pilot=session.charid, station=session.stationid, corporation=session.corpid,
                      role=session.corprole, language=localization.util.GetLanguageID(),
                      trit=snapshot(existing), pyerite=snapshot(find_window(core, pyerite)),
                      mission=snapshot(find_window(core, mission)), daily=snapshot(find_window(core, daily)),
                      corporationGoal=snapshot(find_window(core, corporation_goal)),
                      reused=existing is find_window(core, trit), boardJob=board.get_open_job_id(),
                      openWindows=len(core.registry.GetWindowsByClass(JobDetailsWindow)),
                      buttons=[unicode(button['label']) for button in trit.get_buttons() if 'label' in button])
        board.Close()
        result['survivesBoardClose'] = not existing.destroyed and not find_window(core, pyerite).destroyed
        return result
    finally:
        job_board_service.uicore = core
        for window in uicore.registry.GetWindowsByClass(JobDetailsWindow):
            window.Close()
        board = JobBoardWindow.GetIfOpen()
        if board:
            board.Close()
        repository.stopped_viewing(viewer, [session.solarsystemid2])
        host.Close()
        for provider, was_enabled in zip(providers, enabled):
            if not was_enabled:
                provider._update_provider_state(False)


result = observe()
