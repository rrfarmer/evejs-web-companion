"""Read the live Opportunities mission link before, during and after a solo fleet."""
import blue
import localization
from carbonui import const as uiconst
from carbonui.primitives.container import Container
from jobboard.client import get_agent_mission_job, get_job_board_service
from jobboard.client.features.agent_missions import AgentMissionsJobProvider
from jobboard.client.features.agent_missions.page import AgentMissionPage


def observe():
    if session.stationid != 60000457 or session.fleetid:
        raise RuntimeError('Start docked at the staged Niyabainen station outside a fleet')
    provider = get_job_board_service().get_provider(AgentMissionsJobProvider.PROVIDER_ID)
    if provider is None:
        raise RuntimeError('Opportunities mission provider unavailable')
    fleet = sm.GetService('fleet')
    host = Container(parent=uicore.layer.main, state=uiconst.UI_HIDDEN)
    enabled = provider._enabled
    try:
        if not enabled:
            provider._update_provider_state(True)
        provider.refresh_jobs()
        job = get_agent_mission_job(3017115)
        if job is None or job.content_id != 15553 or not job.is_offered:
            raise RuntimeError('Start with the pending Materials For War Preparation offer')

        def read():
            page = AgentMissionPage(parent=host, job=job, show_related=False)
            try:
                button = next((child for child in page._top_buttons_container.children if child.name == 'link_button'), None)
                drag = job.get_drag_data()
                data = button.GetDragData() if button else []
                link = data[0].get_link() if data else None
                return dict(fleetID=session.fleetid, button=bool(button), count=len(drag),
                            url=link.url if link else None, text=link.text if link else None,
                            markup=unicode(link) if link else None, hint=unicode(button.hint) if button else None,
                            matches=bool(link and drag[0].get_link() == link))
            finally:
                page.Close()

        before = read()
        fleet.CreateFleet()
        for unused in xrange(40):
            if session.fleetid and fleet.IsBoss():
                break
            blue.pyos.synchro.SleepWallclock(250)
        if not session.fleetid:
            raise RuntimeError('Solo fleet did not open')
        joined = read()
        fleet.LeaveFleet()
        for unused in xrange(40):
            if not session.fleetid:
                break
            blue.pyos.synchro.SleepWallclock(250)
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    contentID=job.content_id, state=job.state, before=before, joined=joined, after=read())
    finally:
        if session.fleetid:
            fleet.LeaveFleet()
        host.Close()
        if not enabled:
            provider._update_provider_state(False)


result = observe()
