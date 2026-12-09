"""Measure tracking from the native Opportunities mission page."""
import blue
import localization
from carbonui import const as uiconst
from carbonui.primitives.container import Container
from jobboard.client import get_agent_mission_job, get_job_board_service
from jobboard.client.features.agent_missions import AgentMissionsJobProvider
from jobboard.client.features.agent_missions.page import AgentMissionPage
from jobboard.client.ui.track_button import TrackJobButton


def descendants(root):
    for child in getattr(root, 'children', ()):
        yield child
        for nested in descendants(child):
            yield nested


def observe():
    if session.stationid != 60000457:
        raise RuntimeError('Start docked at the staged Niyabainen station')
    provider = get_job_board_service().get_provider(AgentMissionsJobProvider.PROVIDER_ID)
    if provider is None:
        raise RuntimeError('Opportunities mission provider unavailable')
    enabled = provider._enabled
    host = Container(parent=uicore.layer.main, align=uiconst.TOPLEFT, width=400, height=700, state=uiconst.UI_PICKCHILDREN)
    job = None
    initial = None
    try:
        if not enabled:
            provider._update_provider_state(True)
        provider.refresh_jobs()
        job = get_agent_mission_job(3017115)
        if job is None or job.content_id != 15553 or not job.is_offered or job.is_tracked:
            raise RuntimeError('Start with the untracked Materials For War Preparation offer')
        page = AgentMissionPage(parent=host, job=job, show_related=False)
        blue.pyos.synchro.SleepWallclock(700)
        button = next(child for child in descendants(page._cta_buttons) if isinstance(child, TrackJobButton))

        def read():
            return dict(label=unicode(button.label), visible=button.display, tracked=job.is_tracked,
                        trackable=job.is_trackable, active=job.is_available_in_active, state=job.state)

        initial = read()
        button._on_click()
        blue.pyos.synchro.SleepWallclock(300)
        tracked = read()
        button._on_click()
        blue.pyos.synchro.SleepWallclock(300)
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    contentID=job.content_id, initial=initial, tracked=tracked, restored=read())
    finally:
        if job is not None and initial is not None and job.is_tracked != initial['tracked']:
            job.toggle_tracked_by_player()
        host.Close()
        if not enabled:
            provider._update_provider_state(False)


result = observe()
