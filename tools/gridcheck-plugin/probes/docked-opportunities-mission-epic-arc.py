"""Open an epic-arc offer on the disposable Niyabainen fixture pilot."""
import blue
import localization
from eve.common.lib import appConst
from jobboard.client import get_agent_mission_job, get_job_board_service
from jobboard.client.features.agent_missions import AgentMissionsJobProvider
from jobboard.client.features.epic_arcs.provider import EpicArcsProvider
from jobboard.client.ui.job_board_window import JobBoardWindow


def observe():
    if session.charid != 140000006:
        raise RuntimeError('Expected the disposable native pilot')
    agent_id, station_id = 3019356, 60012607
    if session.stationid != station_id:
        sm.RemoteSvc('slash').SlashCmd('/tr me %s' % station_id)
        for unused in xrange(60):
            if session.stationid == station_id:
                break
            blue.pyos.synchro.SleepWallclock(200)
    if session.stationid != station_id:
        raise RuntimeError('Fixture did not dock at the epic-arc agent')
    agent = sm.GetService('agents').GetAgentMoniker(agent_id)
    (_, actions), _ = agent.DoAction(None)
    request = next((action_id for action_id, kind in actions
                    if kind == appConst.agentDialogueButtonRequestMission), None)
    if request is not None:
        agent.DoAction(request)
    service = get_job_board_service()
    missions = service.get_provider(AgentMissionsJobProvider.PROVIDER_ID)
    arcs = service.get_provider(EpicArcsProvider.PROVIDER_ID)
    if missions is None or arcs is None:
        raise RuntimeError('Native mission or epic arc provider unavailable')
    enabled = [provider._enabled for provider in (missions, arcs)]
    try:
        for provider in (missions, arcs):
            if not provider._enabled:
                provider._update_provider_state(True)
            provider.refresh_jobs()
        mission = get_agent_mission_job(agent_id)
        if mission is None or mission.content_id != 14117:
            raise RuntimeError('Epic arc root did not offer the staged first mission')
        label = localization.GetByLabel('UI/Opportunities/ViewEpicArc')
        action = next((entry for entry in mission.get_cta_buttons() if entry.get('label') == label), None)
        if not action:
            raise RuntimeError('Active epic-arc mission has no View Epic Arc action')
        action['on_click']()
        blue.pyos.synchro.SleepWallclock(650)
        board = JobBoardWindow.GetIfOpen()
        dest = board.get_open_job_id() if board else None
        arc = arcs.get_job(dest) if dest else None
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    mission=mission.content_id, agent=mission.agent_id, state=mission.state, title=unicode(mission.title),
                    label=unicode(label), menu=[unicode(row.GetText()) for row in mission.get_menu().GetEntries() if row and row.GetText() == label],
                    destination=dest, arc=arc.content_id if arc else None, arcTitle=unicode(arc.title) if arc else None)
    finally:
        window = JobBoardWindow.GetIfOpen()
        if window:
            window.Close()
        for provider, was_enabled in zip((missions, arcs), enabled):
            if not was_enabled:
                provider._update_provider_state(False)


result = observe()
