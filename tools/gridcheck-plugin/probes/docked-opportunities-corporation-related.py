"""Measure corporation projects as Related Opportunities sources and candidates."""
import blue
import localization
from carbonui import const as uiconst
from carbonui.primitives.container import Container
from corporation.client.goals.featureFlag import are_corporation_goals_enabled
from jobboard.client import get_agent_mission_job, get_job_board_service
from jobboard.client.features.agent_missions import AgentMissionsJobProvider
from jobboard.client.features.agent_missions.page import AgentMissionPage
from jobboard.client.features.corporation_goals.page import CorporationGoalPage
from jobboard.client.features.corporation_goals.provider import CorporationGoalsProvider
from jobboard.client.features.daily_goals.page import DailyGoalPage
from jobboard.client.features.daily_goals.provider import DailyGoalsProvider
from jobboard.client.features.epic_arcs.provider import EpicArcsProvider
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
        return dict(id=source.job_id, name=unicode(source.title), system=source.solar_system_id, tags=profile.content_tag_scores,
                    cards=[dict(id=job.job_id, name=unicode(job.title), system=job.solar_system_id,
                                score=profile.calculate_relevance_score(job.content_tag_ids, job.solar_system_id))
                           for job in related._jobs_by_id.values()])
    finally:
        page.Close()


def observe():
    if session.charid != 140000006 or session.stationid != 60012607 or session.corpid != 98000000:
        raise RuntimeError('Start on the staged native Arnon corporation fixture')
    service = get_job_board_service()
    providers = [service.get_provider(cls.PROVIDER_ID) for cls in
                 (AgentMissionsJobProvider, DailyGoalsProvider, EpicArcsProvider, CorporationGoalsProvider)]
    enabled = [provider._enabled for provider in providers]
    host = Container(parent=uicore.layer.main, state=uiconst.UI_HIDDEN)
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
        projects = [job for job in providers[3].get_jobs().values()
                    if job.is_available_in_browse and unicode(job.title).startswith('14734 ')]
        if len(projects) != 2:
            raise RuntimeError('Expected both staged projects, found %d; enabled=%s, active IDs=%s, cached=%s, provider=%s'
                               % (len(projects), are_corporation_goals_enabled(), list(controller._active_goal_ids),
                                  len(controller.get_cached_active_goals()), list(providers[3].get_jobs())))
        combat_goal = next(job for job in providers[1].get_jobs().values()
                           if job.is_available_in_browse and 'activity_combat' in job.content_tag_ids)
        mission = get_agent_mission_job(3019356)
        return dict(pilot=session.charid, station=session.stationid, corporation=session.corpid,
                    language=localization.util.GetLanguageID(),
                    heading=localization.GetByLabel('UI/Opportunities/RelatedOpportunities'),
                    projects=[read(project, CorporationGoalPage, host) for project in projects],
                    mission=read(mission, AgentMissionPage, host),
                    daily=read(combat_goal, DailyGoalPage, host))
    finally:
        host.Close()
        for provider, was_enabled in zip(providers, enabled):
            if not was_enabled:
                provider._update_provider_state(False)


result = observe()
