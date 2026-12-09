"""Measure Shift-click on an existing first Blood-Stained Stars offer."""
import blue
import localization
from carbonui import uiconst
from eve.common.lib import appConst
from jobboard.client import get_agent_mission_job, get_job_board_service, job_board_service
from jobboard.client.features.agent_missions import AgentMissionsJobProvider
from jobboard.client.features.epic_arcs.provider import EpicArcsProvider
from jobboard.client.ui.job_board_window import JobBoardWindow, JobDetailsWindow


class ShiftKey(object):
    def __init__(self, core):
        self.core = core
        self.uilib = self

    def Key(self, key):
        return key == uiconst.VK_SHIFT or self.core.uilib.Key(key)

    def __getattr__(self, name):
        return getattr(self.core, name)


def observe():
    if session.charid != 140000006 or session.stationid != 60012607:
        raise RuntimeError('Start on the staged Sister Alitura fixture')
    service = get_job_board_service()
    providers = [service.get_provider(cls.PROVIDER_ID) for cls in (AgentMissionsJobProvider, EpicArcsProvider)]
    enabled = [provider._enabled for provider in providers]
    core = uicore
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
        if not mission or mission.content_id != 14117:
            raise RuntimeError('Expected the first offered epic-arc mission')
        arc = providers[1].get_job(mission.epic_arc_job_id)
        if not arc or arc.content_id != 29:
            raise RuntimeError('Expected the native Blood-Stained Stars job')
        label = localization.GetByLabel('UI/Opportunities/ViewEpicArc')
        action = next(row['on_click'] for row in mission.get_cta_buttons() if row['label'] == label)
        service.open_job(mission.job_id, instanced=False)
        blue.pyos.synchro.SleepWallclock(600)
        board = JobBoardWindow.GetIfOpen()
        job_board_service.uicore = ShiftKey(core)
        action()
        blue.pyos.synchro.SleepWallclock(650)
        windows = uicore.registry.GetWindowsByClass(JobDetailsWindow)
        details = next(window for window in windows if window.job_id == arc.job_id)
        arc.on_click()
        blue.pyos.synchro.SleepWallclock(250)
        same = [window for window in uicore.registry.GetWindowsByClass(JobDetailsWindow) if window.job_id == arc.job_id]
        board_job = board.get_open_job_id()
        board.Close()
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    arc=arc.content_id, mission=mission.content_id, caption=unicode(details.GetCaption()),
                    size=[details.width, details.height], minimum=list(details.default_minSize),
                    reused=len(same) == 1 and same[0] is details, boardJob=board_job,
                    survivesBoardClose=not details.destroyed)
    finally:
        job_board_service.uicore = core
        for window in uicore.registry.GetWindowsByClass(JobDetailsWindow):
            window.Close()
        board = JobBoardWindow.GetIfOpen()
        if board:
            board.Close()
        for provider, was_enabled in zip(providers, enabled):
            if not was_enabled:
                provider._update_provider_state(False)


result = observe()
