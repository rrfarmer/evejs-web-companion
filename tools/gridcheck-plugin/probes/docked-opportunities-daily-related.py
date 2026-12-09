"""Measure AIR daily goals as sources and candidates for Related Opportunities."""
import blue
import localization
from carbonui import const as uiconst
from carbonui.primitives.container import Container
from jobboard.client import get_agent_mission_job, get_job_board_service
from jobboard.client.features.agent_missions import AgentMissionsJobProvider
from jobboard.client.features.agent_missions.page import AgentMissionPage
from jobboard.client.features.daily_goals.page import DailyGoalPage
from jobboard.client.features.daily_goals.provider import DailyGoalsProvider
from jobboard.client.features.epic_arcs.provider import EpicArcsProvider
from jobboard.client.ui.card_section import RelatedJobCardSection


def find_related(root):
    for child in getattr(root, 'children', ()):
        if isinstance(child, RelatedJobCardSection):
            return child
        found = find_related(child)
        if found:
            return found


def read(source, page_class, host):
    page = page_class(parent=host, job=source)
    try:
        section = find_related(page)
        if section is None:
            raise RuntimeError('Related Opportunities was absent for %s' % source.job_id)
        blue.pyos.synchro.SleepWallclock(800)
        profile = section._job_relevance_profile
        return dict(
            id=source.job_id,
            name=unicode(source.title),
            tags=profile.content_tag_scores,
            cards=[dict(id=job.job_id, score=profile.calculate_relevance_score(job.content_tag_ids, job.solar_system_id))
                   for job in section._jobs_by_id.values()])
    finally:
        page.Close()


def observe():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the staged native Arnon fixture')
    service = get_job_board_service()
    providers = [service.get_provider(cls.PROVIDER_ID)
                 for cls in (AgentMissionsJobProvider, EpicArcsProvider, DailyGoalsProvider)]
    enabled = [provider._enabled for provider in providers]
    host = Container(parent=uicore.layer.main, state=uiconst.UI_HIDDEN)
    try:
        for provider in providers:
            if not provider._enabled:
                provider._update_provider_state(True)
            provider.refresh_jobs()
        goals = [job for job in providers[2].get_jobs().values() if job.is_available_in_browse]
        mission = get_agent_mission_job(3019356)
        return dict(
            pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
            heading=localization.GetByLabel('UI/Opportunities/RelatedOpportunities'),
            goals=[read(goal, DailyGoalPage, host) for goal in goals],
            mission=read(mission, AgentMissionPage, host) if mission else None)
    finally:
        host.Close()
        for provider, was_enabled in zip(providers, enabled):
            if not was_enabled:
                provider._update_provider_state(False)


result = observe()
