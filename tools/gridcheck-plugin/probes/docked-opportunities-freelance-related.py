"""Measure docked freelance project recommendations in the nearby Opportunities feed."""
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
from jobboard.client.features.freelance_projects.page import FreelanceProjectPage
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
        section = find_related(page)
        if section is None:
            raise RuntimeError('Related Opportunities was absent for %s' % source.job_id)
        blue.pyos.synchro.SleepWallclock(900)
        profile = section._job_relevance_profile
        return dict(id=source.job_id, name=unicode(source.title), system=source.solar_system_id, tags=profile.content_tag_scores,
                    cards=[dict(id=job.job_id, name=unicode(job.title), system=job.solar_system_id,
                                score=profile.calculate_relevance_score(job.content_tag_ids, job.solar_system_id))
                           for job in section._jobs_by_id.values()])
    finally:
        page.Close()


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
        return dict(pilot=session.charid, station=session.stationid, corporation=session.corpid,
                    language=localization.util.GetLanguageID(),
                    heading=localization.GetByLabel('UI/Opportunities/RelatedOpportunities'),
                    projects=[read(project, FreelanceProjectPage, host) for project in projects],
                    daily=read(daily, DailyGoalPage, host), mission=read(mission, AgentMissionPage, host))
    finally:
        repository.stopped_viewing(viewer, [session.solarsystemid2])
        host.Close()
        for provider, was_enabled in zip(providers, enabled):
            if not was_enabled:
                provider._update_provider_state(False)


result = observe()
