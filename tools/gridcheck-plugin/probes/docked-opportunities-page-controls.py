"""Measure the native Opportunities briefing disclosure on a live mission."""
import blue
import localization
from carbonui import const as uiconst
from carbonui.primitives.container import Container
from jobboard.client import get_agent_mission_job, get_job_board_service
from jobboard.client.features.agent_missions import AgentMissionsJobProvider
from jobboard.client.features.agent_missions.page import AgentMissionPage
from jobboard.client.ui.pages.details_page import DetailsSection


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
    try:
        if not enabled:
            provider._update_provider_state(True)
        provider.refresh_jobs()
        job = get_agent_mission_job(3017115)
        if job is None or job.content_id != 15553:
            raise RuntimeError('Opportunities did not return the staged offer')
        page = AgentMissionPage(parent=host, job=job, show_related=False)
        blue.pyos.synchro.SleepWallclock(700)
        card = next(node for node in descendants(page)
                    if isinstance(node, DetailsSection) and node._max_content_height is not None)

        def read():
            content = card.content_container
            return dict(collapsed=card._collapsed, visible=card._expand_container.display,
                        height=content.GetAbsoluteSize()[1], naturalHeight=content.GetAutoSize()[1],
                        limit=content.maxHeight, controlHeight=card._expand_container.height)

        card._update_collapse_display(animate=False)
        blue.pyos.synchro.SleepWallclock(300)
        before = read()
        card._expand_container.OnClick()
        blue.pyos.synchro.SleepWallclock(400)
        opened = read()
        card._expand_container.OnClick()
        blue.pyos.synchro.SleepWallclock(400)
        after = read()
        return dict(pilot=session.charid, station=session.stationid, language=localization.util.GetLanguageID(),
                    contentID=job.content_id, title=unicode(card.header.text), before=before, opened=opened, after=after)
    finally:
        host.Close()
        if not enabled:
            provider._update_provider_state(False)


result = observe()
