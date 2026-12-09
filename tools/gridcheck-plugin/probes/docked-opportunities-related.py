"""Measure native Related Opportunities on epic arc and agent mission pages."""
import blue
import localization
from carbonui import const as uiconst
from carbonui.primitives.container import Container
from jobboard.client.features.agent_missions.page import AgentMissionPage
from jobboard.client.ui.card_section import RelatedJobCardSection

from eve.common.lib import appConst
from jobboard.client import get_agent_mission_job, get_job_board_service
from jobboard.client.features.agent_missions import AgentMissionsJobProvider
from jobboard.client.features.epic_arcs.page import EpicArcPage
from jobboard.client.features.epic_arcs.provider import EpicArcsProvider
from jobboard.client.ui.job_board_window import JobBoardWindow, JobDetailsWindow


def descendants(root):
    for child in getattr(root, 'children', ()):
        yield child
        for nested in descendants(child):
            yield nested


def observe():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the staged Sister Alitura fixture')
    service = get_job_board_service()
    providers = [service.get_provider(cls.PROVIDER_ID) for cls in (AgentMissionsJobProvider, EpicArcsProvider)]
    enabled = [provider._enabled for provider in providers]
    host = Container(parent=uicore.layer.main, state=uiconst.UI_HIDDEN)
    try:
        agent = sm.GetService('agents').GetAgentMoniker(3019356)
        (_, actions), _ = agent.DoAction(None)
        request = next((action_id for action_id, kind in actions
                        if kind == appConst.agentDialogueButtonRequestMission), None)
        if request is not None:
            agent.DoAction(request)
        for provider in providers:
            if not provider._enabled:
                provider._update_provider_state(True)
            provider.refresh_jobs()
        mission = get_agent_mission_job(3019356)
        arc = providers[1].get_job(mission.epic_arc_job_id)
        if not arc or arc.content_id != 29:
            raise RuntimeError('Expected the native Blood-Stained Stars job')

        def read(job, page):
            for _ in range(12):
                section = next((node for node in descendants(page) if isinstance(node, RelatedJobCardSection)), None)
                if section is not None:
                    break
                blue.pyos.synchro.SleepWallclock(250)
            if section is None:
                raise RuntimeError('Related Opportunities did not appear for %s' % job.job_id)
            blue.pyos.synchro.SleepWallclock(1300)
            profile = section._job_relevance_profile
            cards = [dict(id=entry.job_id, score=profile.calculate_relevance_score(entry.content_tag_ids, entry.solar_system_id))
                     for entry in section._jobs_by_id.values()]
            labels = [unicode(node.text) for node in descendants(section) if hasattr(node, 'text')]
            return dict(id=job.job_id, tags=profile.content_tag_scores, cards=cards, labels=labels)

        ore_arc = providers[1].get_job('epic_arcs:128')
        storyline = get_agent_mission_job(3017115)
        measurements = dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                            sisters=read(arc, EpicArcPage(parent=host, job=arc)),
                            ore=read(ore_arc, EpicArcPage(parent=host, job=ore_arc)),
                            mission=read(mission, AgentMissionPage(parent=host, job=mission)))
        if storyline:
            measurements['storyline'] = read(storyline, AgentMissionPage(parent=host, job=storyline))
        window = JobDetailsWindow.Open(windowInstanceID=mission.job_id, job_id=mission.job_id, job=mission)
        try:
            measurements['detached'] = read(mission, window)
        finally:
            window.Close()
        return measurements
    finally:
        host.Close()
        board = JobBoardWindow.GetIfOpen()
        if board:
            board.Close()
        for provider, was_enabled in zip(providers, enabled):
            if not was_enabled:
                provider._update_provider_state(False)


result = observe()
