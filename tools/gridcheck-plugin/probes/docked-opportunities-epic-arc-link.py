"""Measure native epic-arc link drag data and navigation outside a fleet."""
import blue
import localization
from carbonui import const as uiconst
from carbonui.primitives.container import Container
from eve.common.lib import appConst
from jobboard.client import get_agent_mission_job, get_job_board_service, job_board_service, link as job_link
from jobboard.client.ui.job_board_window import JobBoardWindow, JobDetailsWindow
from jobboard.client.features.agent_missions import AgentMissionsJobProvider
from jobboard.client.features.epic_arcs.page import EpicArcPage
from jobboard.client.features.epic_arcs.provider import EpicArcsProvider


class ShiftKey(object):
    def __init__(self, core):
        self.core = core
        self.uilib = self

    def Key(self, key):
        return key == uiconst.VK_SHIFT or self.core.uilib.Key(key)

    def __getattr__(self, name):
        return getattr(self.core, name)


def observe():
    if session.charid != 140000006 or session.stationid != 60012607 or session.fleetid:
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
        page = EpicArcPage(parent=host, job=arc, show_related=False)
        card = arc.construct_card(parent=host)
        blue.pyos.synchro.SleepWallclock(550)
        button = next(child for child in page._top_buttons_container.children if child.name == 'link_button')
        page_data = button.GetDragData()
        card_data = card.GetDragData()
        link = page_data[0].get_link()
        card_link = card_data[0].get_link()
        job_link._handle_link(link.url)
        blue.pyos.synchro.SleepWallclock(750)
        board = JobBoardWindow.GetIfOpen()
        job_board_service.uicore = ShiftKey(uicore)
        try:
            job_link._handle_link(link.url)
            blue.pyos.synchro.SleepWallclock(650)
            separate = next((window for window in uicore.registry.GetWindowsByClass(JobDetailsWindow)
                             if window.job_id == arc.job_id), None)
        finally:
            job_board_service.uicore = uicore
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    fleetID=session.fleetid, arc=arc.content_id, active=arc.is_active, url=unicode(link.url),
                    text=unicode(link.text), markup=unicode(link), count=len(page_data), cardCount=len(card_data),
                    matches=link.url == card_link.url and link.text == card_link.text,
                    dragHint=unicode(button.hint), linkHint=unicode(job_link._get_link_hint(link.url)),
                    destination=board.get_open_job_id() if board else None,
                    separate=separate.job_id if separate else None)
    finally:
        host.Close()
        board = JobBoardWindow.GetIfOpen()
        if board:
            board.Close()
        for window in uicore.registry.GetWindowsByClass(JobDetailsWindow):
            window.Close()
        for provider, was_enabled in zip(providers, enabled):
            if not was_enabled:
                provider._update_provider_state(False)


result = observe()
