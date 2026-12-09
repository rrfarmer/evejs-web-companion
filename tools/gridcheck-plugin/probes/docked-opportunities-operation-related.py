"""Measure native Related Opportunities on owned Mercenary Tactical Operations."""
import blue
import localization
from carbonui import const as uiconst
from carbonui.primitives.container import Container
from jobboard.client import get_agent_mission_job, get_job_board_service
from jobboard.client.features.agent_missions import AgentMissionsJobProvider
from jobboard.client.features.agent_missions.page import AgentMissionPage
from jobboard.client.features.corporation_goals.provider import CorporationGoalsProvider
from jobboard.client.features.daily_goals.provider import DailyGoalsProvider
from jobboard.client.features.dungeons.combat_anomalies.provider import CombatAnomaliesProvider
from jobboard.client.features.dungeons.ore_anomalies.provider import OreAnomaliesProvider
from jobboard.client.features.dungeons.page import DungeonPage
from jobboard.client.features.epic_arcs.provider import EpicArcsProvider
from jobboard.client.features.mercenary_tactical_operations.provider import MTOJobProvider
from jobboard.client.features.mercenary_tactical_operations.page import MTOPage
from jobboard.client.ui.card_section import RelatedJobCardSection


def find_related(root):
    for child in getattr(root, 'children', ()):
        if isinstance(child, RelatedJobCardSection):
            return child
        found = find_related(child)
        if found is not None:
            return found


def read(job, page_class, host):
    page = page_class(parent=host, job=job)
    try:
        blue.pyos.synchro.SleepWallclock(950)
        related = find_related(page)
        if related is None:
            raise RuntimeError('Missing recommendations for %s' % job.job_id)
        profile = related._job_relevance_profile

        def row(candidate):
            return dict(id=candidate.job_id, title=unicode(candidate.title),
                        dungeon=getattr(candidate, 'dungeon_id', None), system=candidate.solar_system_id,
                        score=profile.calculate_relevance_score(candidate.content_tag_ids, candidate.solar_system_id))

        return dict(id=job.job_id, title=unicode(job.title), system=job.solar_system_id,
                    feature=unicode(job.feature_title), tags=profile.content_tag_scores,
                    cards=[row(candidate) for candidate in related._jobs_by_id.values()],
                    eligible=[row(candidate) for candidate in related._service.get_related_jobs(profile) if candidate is not job])
    finally:
        page.Close()


def observe():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the staged native Arnon fixture')
    service = get_job_board_service()
    classes = (AgentMissionsJobProvider, EpicArcsProvider, DailyGoalsProvider, CorporationGoalsProvider,
               CombatAnomaliesProvider, OreAnomaliesProvider, MTOJobProvider)
    providers = [service.get_provider(cls.PROVIDER_ID) for cls in classes]
    enabled = [provider._enabled for provider in providers]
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
        expected = (12355, 12356)
        for _ in range(28):
            operations = {job.dungeon_id: job for job in providers[-1].get_jobs().values()
                          if job.is_available_in_browse and job.dungeon_id in expected}
            if len(operations) == 2:
                break
            blue.pyos.synchro.SleepWallclock(250)
        if len(operations) != 2:
            raise RuntimeError('Expected both native operation fixtures, got %r' % operations.keys())
        combat = min((job for job in providers[4].get_jobs().values() if job.is_available_in_browse),
                     key=lambda job: job.instance_id)
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    heading=localization.GetByLabel('UI/Opportunities/RelatedOpportunities'),
                    operations={str(dungeon_id): read(operations[dungeon_id], MTOPage, host) for dungeon_id in expected},
                    mission=read(get_agent_mission_job(3019356), AgentMissionPage, host),
                    combat=read(combat, DungeonPage, host))
    finally:
        host.Close()
        for provider, was_enabled in zip(providers, enabled):
            if not was_enabled:
                provider._update_provider_state(False)


result = observe()
