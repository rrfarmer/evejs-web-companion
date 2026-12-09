"""Measure detached Mercenary Tactical Operations and their Related Opportunities."""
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
from jobboard.client.features.mercenary_tactical_operations.provider import MTOJobProvider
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


def read(job):
    window = window_for(job)
    related = find_related(window)
    if related is None:
        raise RuntimeError('Missing recommendations for %s' % job.job_id)
    profile = related._job_relevance_profile

    def row(candidate):
        return dict(id=candidate.job_id, title=unicode(candidate.title),
                    score=profile.calculate_relevance_score(candidate.content_tag_ids, candidate.solar_system_id))

    return dict(id=job.job_id, title=unicode(job.title), caption=unicode(window.GetCaption()),
                status=unicode(job.subtitle), size=[window.width, window.height], minimum=list(window.default_minSize),
                cards=[row(candidate) for candidate in related._jobs_by_id.values()],
                eligible=[row(candidate) for candidate in related._service.get_related_jobs(profile) if candidate is not job])


def observe():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the staged native Arnon fixture')
    service = get_job_board_service()
    classes = (AgentMissionsJobProvider, EpicArcsProvider, DailyGoalsProvider, CorporationGoalsProvider,
               CombatAnomaliesProvider, OreAnomaliesProvider, MTOJobProvider)
    providers = [service.get_provider(cls.PROVIDER_ID) for cls in classes]
    enabled = [provider._enabled for provider in providers]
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
        one, two = [operations[id] for id in expected]
        mission = get_agent_mission_job(3019356)
        service.open_job(mission.job_id, instanced=False)
        blue.pyos.synchro.SleepWallclock(800)
        board = JobBoardWindow.GetIfOpen()
        job_board_service.uicore = ShiftKey(core)
        combat.on_click()
        blue.pyos.synchro.SleepWallclock(1000)
        combat_related = find_related(window_for(combat))
        combat_related._jobs_by_id[one.job_id].on_click()
        blue.pyos.synchro.SleepWallclock(1000)
        first_window = window_for(one)
        one.on_click()
        find_related(first_window)._jobs_by_id[two.job_id].on_click()
        blue.pyos.synchro.SleepWallclock(1000)
        second_window = window_for(two)
        report = dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                      operations={str(dungeon_id): read(operations[dungeon_id]) for dungeon_id in expected},
                      combat=read(combat), boardJob=board.get_open_job_id(),
                      reused=first_window is window_for(one),
                      openWindows=len(core.registry.GetWindowsByClass(JobDetailsWindow)))
        board.Close()
        report['survivesBoardClose'] = not first_window.destroyed and not second_window.destroyed
        job_board_service.uicore = core
        two.on_click()
        blue.pyos.synchro.SleepWallclock(800)
        report['reopensInline'] = JobBoardWindow.GetIfOpen().get_open_job_id() == two.job_id
        return report
    finally:
        job_board_service.uicore = core
        for window in core.registry.GetWindowsByClass(JobDetailsWindow):
            window.Close()
        if JobBoardWindow.GetIfOpen():
            JobBoardWindow.GetIfOpen().Close()
        for provider, was_enabled in zip(providers, enabled):
            if not was_enabled:
                provider._update_provider_state(False)


result = observe()
