"""Measure native epic-arc category chips and their feature page."""
import blue
import localization
from carbonui import const as uiconst
from carbonui.control.chip import ContentTagChip
from carbonui.primitives.container import Container
from eve.common.lib import appConst
from jobboard.client import get_agent_mission_job, get_job_board_service
from jobboard.client.features.agent_missions import AgentMissionsJobProvider
from jobboard.client.features.agent_missions.page import AgentMissionPage
from jobboard.client.features.epic_arcs.feature_page import EpicArcsFeaturePage
from jobboard.client.features.epic_arcs.page import EpicArcPage
from jobboard.client.features.epic_arcs.provider import EpicArcsProvider
from jobboard.client.ui.job_board_window import JobBoardWindow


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
        arc_page = EpicArcPage(parent=host, job=arc, show_related=False)
        mission_page = AgentMissionPage(parent=host, job=mission, show_related=False)

        def click_category(source, seed=None):
            chip = next(node for node in descendants(source._header_container)
                        if isinstance(node, ContentTagChip) and node._value == 'feature_epic_arcs')
            if seed:
                service.open_browse_page(keyword=seed)
                blue.pyos.synchro.SleepWallclock(400)
            chip.OnClick()
            blue.pyos.synchro.SleepWallclock(600)
            board = JobBoardWindow.GetIfOpen()
            controller = board._controller
            page = next(node for node in descendants(board._content_container) if isinstance(node, EpicArcsFeaturePage))
            filters = controller.page_controller
            jobs = list(page._get_jobs())
            return dict(text=unicode(chip._label.text), icon=chip._label.left > 0, tag=chip._value,
                        page=controller.page_id, selected=list(filters.content_tag_ids), keywords=list(filters.keywords),
                        title=unicode(page._page_title), description=unicode(page._page_description), hint=unicode(page.info_tooltip),
                        jobs=sorted(job.job_id for job in jobs), providers=sorted(set(job.provider_id for job in jobs)))

        from_arc = click_category(arc_page, 'fixture search')
        from_mission = click_category(mission_page)
        JobBoardWindow.GetIfOpen()._controller.page_controller.add_keyword('sterne')
        revisited = click_category(arc_page, 'fixture revisit')
        JobBoardWindow.GetIfOpen()._controller.page_controller.remove_keyword('sterne')
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    arc=arc.content_id, mission=mission.content_id, fromArc=from_arc, fromMission=from_mission,
                    revisited=revisited)
    finally:
        host.Close()
        board = JobBoardWindow.GetIfOpen()
        if board:
            board.Close()
        for provider, was_enabled in zip(providers, enabled):
            if not was_enabled:
                provider._update_provider_state(False)


result = observe()
