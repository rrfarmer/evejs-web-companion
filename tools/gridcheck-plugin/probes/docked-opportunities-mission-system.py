"""Read the native mission header's solar-system chip and its menu."""
import blue
import localization
from carbonui import const as uiconst
from carbonui.control.contextMenu.menuDataFactory import CreateMenuDataFromRawTuples
from carbonui.primitives.container import Container
from jobboard.client import get_agent_mission_job, get_job_board_service
from jobboard.client.features.agent_missions import AgentMissionsJobProvider
from jobboard.client.features.agent_missions.page import AgentMissionPage


def observe():
    if session.stationid != 60000457:
        raise RuntimeError('Start docked at the staged Niyabainen station')
    provider = get_job_board_service().get_provider(AgentMissionsJobProvider.PROVIDER_ID)
    if provider is None:
        raise RuntimeError('Opportunities mission provider unavailable')
    enabled = provider._enabled
    host = Container(parent=uicore.layer.main, state=uiconst.UI_HIDDEN)
    try:
        if not enabled:
            provider._update_provider_state(True)
        provider.refresh_jobs()
        job = get_agent_mission_job(3017115)
        if job is None or job.content_id != 15553 or not job.is_offered:
            raise RuntimeError('Start with the pending Materials For War Preparation offer')
        page = AgentMissionPage(parent=host, job=job, show_related=False)
        blue.pyos.synchro.SleepWallclock(700)
        chip = page._solar_system_chip

        def read():
            chip._update_jumps()
            raw_menu = chip.GetMenu()
            menu = raw_menu if hasattr(raw_menu, 'GetEntries') else CreateMenuDataFromRawTuples(raw_menu)
            return dict(system=chip._solar_system_id, name=unicode(chip._location_label.text),
                        security=unicode(chip._security_status_label.text), distance=unicode(chip._jump_label.text),
                        menu=[dict(path=row.GetLabelPath(), text=unicode(row.GetText()))
                              for row in menu.GetEntries() if row is not None])

        local = read()
        chip.set_solar_system_id(30000144)
        staged_remote = read()
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    contentID=job.content_id, local=local, stagedRemote=staged_remote)
    finally:
        host.Close()
        if not enabled:
            provider._update_provider_state(False)


result = observe()
