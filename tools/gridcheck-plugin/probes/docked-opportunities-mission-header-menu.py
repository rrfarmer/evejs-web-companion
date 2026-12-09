"""Measure the player menu attached to the Opportunities mission header."""
import blue
import localization
from carbonui import const as uiconst
from carbonui.primitives.container import Container
from jobboard.client import get_agent_mission_job, get_job_board_service
from jobboard.client.features.agent_missions import AgentMissionsJobProvider
from jobboard.client.features.agent_missions.page import AgentMissionPage


def read(menu, depth=0):
    result = []
    for entry in menu.GetEntries():
        if entry is None:
            continue
        text = unicode(entry.GetText())
        if text in ('QA', 'GM / WM Extras'):
            continue
        sub = entry.GetSubMenuData() if depth == 0 and entry.HasSubMenuData() else None
        result.append(dict(text=text, path=entry.GetLabelPath(), sub=read(sub, depth + 1) if sub else []))
    return result


def observe():
    if session.stationid != 60000457:
        raise RuntimeError('Start docked at the staged Niyabainen station')
    provider = get_job_board_service().get_provider(AgentMissionsJobProvider.PROVIDER_ID)
    if provider is None:
        raise RuntimeError('Opportunities mission provider unavailable')
    enabled = provider._enabled
    host = Container(parent=uicore.layer.main, state=uiconst.UI_HIDDEN)
    job = None
    restore_tracking = False
    try:
        if not enabled:
            provider._update_provider_state(True)
        provider.refresh_jobs()
        job = get_agent_mission_job(3017115)
        if job is None or job.content_id != 15553 or not job.is_offered or job.is_tracked:
            raise RuntimeError('Start with the untracked Materials For War Preparation offer')
        restore_tracking = True
        page = AgentMissionPage(parent=host, job=job, show_related=False)
        blue.pyos.synchro.SleepWallclock(700)
        header = page._header_container
        menu = header.GetMenu()
        initial = read(menu)
        track = next(entry for entry in menu.GetEntries()
                     if entry and entry.GetText() == localization.GetByLabel('UI/Common/Track'))
        track.ExecuteFunction()
        tracked = read(header.GetMenu())
        untrack = next(entry for entry in header.GetMenu().GetEntries()
                       if entry and entry.GetText() == localization.GetByLabel('UI/Common/Untrack'))
        untrack.ExecuteFunction()
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    contentID=job.content_id, initial=initial, tracked=tracked,
                    restored=read(header.GetMenu()), state=job.state)
    finally:
        if job is not None and restore_tracking and job.is_tracked:
            job.toggle_tracked_by_player()
        host.Close()
        if not enabled:
            provider._update_provider_state(False)


result = observe()
