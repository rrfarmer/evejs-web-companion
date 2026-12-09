"""Measure dungeon recommendation cards while docked in the Arnon fixture."""
import blue
import localization
from carbonui import const as uiconst
from carbonui.primitives.container import Container
from jobboard.client import get_agent_mission_job, get_job_board_service
from jobboard.client.features.agent_missions import AgentMissionsJobProvider
from jobboard.client.features.agent_missions.page import AgentMissionPage
from jobboard.client.features.corporation_goals.provider import CorporationGoalsProvider
from jobboard.client.features.daily_goals.page import DailyGoalPage
from jobboard.client.features.daily_goals.provider import DailyGoalsProvider
from jobboard.client.features.dungeons.combat_anomalies.provider import CombatAnomaliesProvider
from jobboard.client.features.dungeons.homefront_operations.provider import HomefrontOperationsProvider
from jobboard.client.features.dungeons.ice_belts.provider import IceBeltsProvider
from jobboard.client.features.dungeons.ore_anomalies.provider import OreAnomaliesProvider
from jobboard.client.features.dungeons.page import DungeonPage
from jobboard.client.features.epic_arcs.provider import EpicArcsProvider
from jobboard.client.features.freelance_projects.provider import FreelanceProjectsProvider
from jobboard.client.ui.card_section import RelatedJobCardSection


def find_related(root):
    for child in getattr(root, 'children', ()):
        if isinstance(child, RelatedJobCardSection):
            return child
        found = find_related(child)
        if found is not None:
            return found


def read(source, page_class, host):
    page = page_class(parent=host, job=source)
    try:
        related = find_related(page)
        if related is None:
            raise RuntimeError('Related Opportunities was absent for %s' % source.job_id)
        blue.pyos.synchro.SleepWallclock(850)
        profile = related._job_relevance_profile
        def row(job):
            return dict(id=job.job_id, name=unicode(job.title), system=job.solar_system_id,
                        score=profile.calculate_relevance_score(job.content_tag_ids, job.solar_system_id))
        return dict(id=source.job_id, name=unicode(source.title), system=source.solar_system_id, tags=profile.content_tag_scores,
                    cards=[row(job) for job in related._jobs_by_id.values()],
                    eligible=[row(job) for job in related._service.get_related_jobs(profile) if job is not source])
    finally:
        page.Close()


def describe(job):
    return dict(id=job.job_id, name=unicode(job.title), system=job.solar_system_id,
                dungeon=job.dungeon_id, instance=job.instance_id, tags=job.content_tag_ids)


def observe():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the staged native Arnon fixture')
    service = get_job_board_service()
    classes = (AgentMissionsJobProvider, EpicArcsProvider, DailyGoalsProvider, CorporationGoalsProvider,
               FreelanceProjectsProvider, CombatAnomaliesProvider, OreAnomaliesProvider, IceBeltsProvider, HomefrontOperationsProvider)
    providers = [service.get_provider(cls.PROVIDER_ID) for cls in classes]
    enabled = [provider._enabled for provider in providers]
    repository = providers[4]._repository
    viewer = 'gridcheck_dungeon_related'
    host = Container(parent=uicore.layer.main, state=uiconst.UI_HIDDEN)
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
            if len(providers[4].get_jobs()) >= 2:
                break
            blue.pyos.synchro.SleepWallclock(250)
        groups = [[job for job in provider.get_jobs().values() if job.is_available_in_browse] for provider in providers[5:]]
        selected = [min(group, key=lambda job: (job.solar_system_id != session.solarsystemid2, job.instance_id))
                    for group in groups if group]
        mission = get_agent_mission_job(3019356)
        daily = next(job for job in providers[2].get_jobs().values()
                     if job.is_available_in_browse and 'activity_combat' in job.content_tag_ids)
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    heading=localization.GetByLabel('UI/Opportunities/RelatedOpportunities'),
                    counts=dict((provider.PROVIDER_ID, len(rows)) for provider, rows in zip(providers[5:], groups)),
                    sites=[describe(job) for group in groups for job in group],
                    pages=[read(job, DungeonPage, host) for job in selected],
                    mission=read(mission, AgentMissionPage, host), daily=read(daily, DailyGoalPage, host))
    finally:
        repository.stopped_viewing(viewer, [session.solarsystemid2])
        host.Close()
        for provider, was_enabled in zip(providers, enabled):
            if not was_enabled:
                provider._update_provider_state(False)


result = observe()
