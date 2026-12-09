"""Observe the native epic-arc location chip and Agency shortcut."""
import blue
import localization
from carbonui import const as uiconst
from carbonui.control.contextMenu.menuDataFactory import CreateMenuDataFromRawTuples
from carbonui.primitives.container import Container
from eve.common.lib import appConst
from eve.client.script.ui.shared.agencyNew.ui.agencyWnd import AgencyWndNew
from jobboard.client import get_agent_mission_job, get_job_board_service
from jobboard.client.features.agent_missions import AgentMissionsJobProvider
from jobboard.client.features.epic_arcs.page import EpicArcPage
from jobboard.client.features.epic_arcs.provider import EpicArcsProvider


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
        page = EpicArcPage(parent=host, job=arc, show_related=False)
        blue.pyos.synchro.SleepWallclock(600)
        chip = page._solar_system_chip
        chip._update_jumps()
        raw_menu = chip.GetMenu()
        menu = raw_menu if hasattr(raw_menu, 'GetEntries') else CreateMenuDataFromRawTuples(raw_menu)
        shortcut = arc.get_buttons()[0]
        shortcut['on_click']()
        blue.pyos.synchro.SleepWallclock(750)
        agency = AgencyWndNew.GetIfOpen()
        group = agency.contentGroup
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    arc=arc.content_id, system=chip._solar_system_id, name=unicode(chip._location_label.text),
                    security=unicode(chip._security_status_label.text), distance=unicode(chip._jump_label.text),
                    menu=[unicode(row.GetText()) for row in menu.GetEntries() if row is not None],
                    agencyLabel=unicode(shortcut['label']), group=group.GetID(), groupName=unicode(group.GetName()))
    finally:
        host.Close()
        agency = AgencyWndNew.GetIfOpen()
        if agency:
            agency.Close()
        for provider, was_enabled in zip(providers, enabled):
            if not was_enabled:
                provider._update_provider_state(False)


result = observe()
