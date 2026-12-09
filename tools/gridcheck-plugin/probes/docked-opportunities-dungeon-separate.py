"""Measure separate anomaly details and recommendation navigation in docked Arnon."""
import blue
import localization
from carbonui import const as uiconst
from jobboard.client import get_agent_mission_job, get_job_board_service, job_board_service
from jobboard.client.features.agent_missions import AgentMissionsJobProvider
from jobboard.client.features.corporation_goals.provider import CorporationGoalsProvider
from jobboard.client.features.daily_goals.provider import DailyGoalsProvider
from jobboard.client.features.dungeons.combat_anomalies.provider import CombatAnomaliesProvider
from jobboard.client.features.dungeons.ore_anomalies.provider import OreAnomaliesProvider
from jobboard.client.features.epic_arcs.provider import EpicArcsProvider
from jobboard.client.features.freelance_projects.provider import FreelanceProjectsProvider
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


def window_for(job):
    return next(window for window in uicore.registry.GetWindowsByClass(JobDetailsWindow) if window.job_id == job.job_id)


def snapshot(job):
    window = window_for(job)
    related = find_related(window)
    if related is None:
        raise RuntimeError('Missing recommendations for %s' % job.job_id)
    profile = related._job_relevance_profile

    def row(candidate):
        return dict(id=candidate.job_id, name=unicode(candidate.title),
                    score=profile.calculate_relevance_score(candidate.content_tag_ids, candidate.solar_system_id))

    return dict(id=job.job_id, caption=unicode(window.GetCaption()), size=[window.width, window.height],
                minimum=list(window.default_minSize),
                cards=[row(candidate) for candidate in related._jobs_by_id.values()],
                eligible=[row(candidate) for candidate in related._service.get_related_jobs(profile) if candidate is not job])


def observe():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the staged native Arnon fixture')
    service = get_job_board_service()
    classes = (AgentMissionsJobProvider, EpicArcsProvider, DailyGoalsProvider, CorporationGoalsProvider,
               FreelanceProjectsProvider, CombatAnomaliesProvider, OreAnomaliesProvider)
    providers = [service.get_provider(cls.PROVIDER_ID) for cls in classes]
    enabled = [provider._enabled for provider in providers]
    repository = providers[4]._repository
    viewer = 'gridcheck_dungeon_details'
    core = uicore
    try:
        controller = providers[3]._controller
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
            if len(providers[4].get_jobs()) >= 2 and all(provider.get_jobs() for provider in providers[5:]):
                break
            blue.pyos.synchro.SleepWallclock(250)
        combat = min((job for job in providers[5].get_jobs().values() if job.is_available_in_browse),
                     key=lambda job: job.instance_id)
        mission = get_agent_mission_job(3019356)
        service.open_job(mission.job_id, instanced=False)
        blue.pyos.synchro.SleepWallclock(800)
        board = JobBoardWindow.GetIfOpen()
        job_board_service.uicore = ShiftKey(core)
        mission.on_click()
        combat.on_click()
        blue.pyos.synchro.SleepWallclock(1100)
        combat_window = window_for(combat)
        combat.on_click()
        related = find_related(combat_window)
        ore = min((job for job in related._jobs_by_id.values() if job.job_id.startswith('ore_anomalies:')),
                  key=lambda job: job.instance_id)
        ore.on_click()
        blue.pyos.synchro.SleepWallclock(1100)
        ore_window = window_for(ore)
        result = dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                      combat=snapshot(combat), ore=snapshot(ore), mission=snapshot(mission),
                      boardJob=board.get_open_job_id(), reused=combat_window is window_for(combat),
                      openWindows=len(core.registry.GetWindowsByClass(JobDetailsWindow)))
        board.Close()
        result['survivesBoardClose'] = not combat_window.destroyed and not ore_window.destroyed
        job_board_service.uicore = core
        ore.on_click()
        blue.pyos.synchro.SleepWallclock(850)
        result['reopensInline'] = JobBoardWindow.GetIfOpen().get_open_job_id() == ore.job_id
        return result
    finally:
        job_board_service.uicore = core
        for window in core.registry.GetWindowsByClass(JobDetailsWindow):
            window.Close()
        if JobBoardWindow.GetIfOpen():
            JobBoardWindow.GetIfOpen().Close()
        repository.stopped_viewing(viewer, [session.solarsystemid2])
        for provider, was_enabled in zip(providers, enabled):
            if not was_enabled:
                provider._update_provider_state(False)


result = observe()
